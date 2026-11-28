import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { jsonResult, safely, type ModuleContext, type ToolkitModule } from "../../core/module.ts";
import type { SupportApi } from "../../core/support-api.ts";
import {
  POSITION_LABEL,
  describeImage,
  matchesFilters,
  playback,
  subjectImages,
  summarize,
  thumbUrl,
} from "./frames.ts";
import type { ExerciseImage, ExerciseImageBoardItem, ExerciseImageDetail, ImageStyle, Subject } from "./types.ts";

const SUBJECTS: Subject[] = ["man", "woman"];

async function defaultStyle(api: SupportApi): Promise<ImageStyle> {
  const { styles } = await api.get<{ styles: ImageStyle[] }>("/api/images/styles");
  const style = styles.find((s) => s.is_default) ?? styles[0];
  if (!style) throw new Error("Support has no image style.");
  return style;
}

/** The image as an MCP image block, resized by Nhost Storage so the agent can look at it. */
async function imageBlock(imageUrl: string, width: number): Promise<CallToolResult["content"][number]> {
  const res = await fetch(thumbUrl(imageUrl, width));
  if (!res.ok) return { type: "text", text: `(image not readable: HTTP ${res.status} for ${imageUrl})` };
  const mimeType = res.headers.get("content-type")?.split(";")[0] || "image/webp";
  const data = Buffer.from(await res.arrayBuffer()).toString("base64");
  return { type: "image", data, mimeType };
}

function register(server: McpServer, ctx: ModuleContext) {
  server.registerTool(
    "images_list_exercises",
    {
      title: "List exercises by image state",
      description:
        "Lists the catalog exercises with their frame-sequence state in the default style: which subjects (man, woman) the app shows, Start+End or Start+Mid+End, and frames per review status. Filters match Support's Images board. Read-only.",
      inputSchema: {
        review: z
          .enum(["pending", "approved", "rejected", "unpublished"])
          .optional()
          .describe("pending/approved/rejected: has at least one frame in that review status; unpublished: has active frames the app does not show"),
        status: z.enum(["complete", "partial", "inactive_only", "empty"]).optional(),
        missing_subject: z.enum(["man", "woman"]).optional().describe("Only exercises whose sequence for this subject is not in the app"),
        query: z.string().optional().describe("Name or #exo_id"),
        limit: z.number().int().min(1).max(300).default(50),
      },
    },
    ({ review, status, missing_subject, query, limit }) =>
      safely(async () => {
        const api = ctx.api();
        const style = await defaultStyle(api);
        const { exercises } = await api.get<{ exercises: ExerciseImageBoardItem[] }>("/api/images/exercises", {
          style: style.id,
        });
        const matching = exercises.filter((ex) =>
          matchesFilters(ex, { review, status, missingSubject: missing_subject, query }),
        );
        return jsonResult({
          style: { code: style.code, published: style.published },
          total: exercises.length,
          matching: matching.length,
          exercises: matching.slice(0, limit).map(summarize),
        });
      }),
  );

  server.registerTool(
    "images_get_exercise",
    {
      title: "Show an exercise's frames",
      description:
        "Shows one exercise's frame sequences in the default style: per subject the live frames (what the app plays) and the candidates (generated, not active), with ids, review status and the Start each Mid/End was drawn on. With show_images, the frames come back as images to look at. Also returns how the app plays the loop. Read-only. Judge a sequence by its loop (see the images skill), never as stills read left to right.",
      inputSchema: {
        exo_id: z.number().int().positive(),
        subject: z.enum(["man", "woman"]).optional().describe("Only this subject"),
        show_images: z.boolean().default(true).describe("Return the live frames as images"),
        show_candidates: z.boolean().default(false).describe("Also return the candidates as images"),
        image_width: z.number().int().min(128).max(1024).default(384),
      },
    },
    ({ exo_id, subject, show_images, show_candidates, image_width }) =>
      safely(async () => {
        const api = ctx.api();
        const style = await defaultStyle(api);
        const { exercise } = await api.get<{ exercise: ExerciseImageDetail }>(`/api/images/exercises/${exo_id}`, {
          style: style.id,
        });
        const subjects = subject ? [subject] : SUBJECTS;
        const loop = playback(exercise.frame_positions);
        const summary = {
          exo_id: exercise.exo_id,
          name: exercise.display_name,
          description: exercise.description,
          style: { code: style.code, published: style.published },
          frames: exercise.two_frames ? "Start + End" : "Start + Mid + End",
          app_loop: loop.order.map((p, i) => `${POSITION_LABEL[p]} ${loop.holdMs[i]} ms`).join(" -> "),
          subjects: subjects.map((s) => {
            const { live, candidates } = subjectImages(exercise.images, s);
            return {
              subject: s,
              in_app: exercise.by_subject.find((b) => b.subject === s)?.sequence ?? "empty",
              live: live.map(describeImage),
              candidates: candidates.map(describeImage),
            };
          }),
        };

        const content: CallToolResult["content"] = [{ type: "text", text: JSON.stringify(summary, null, 2) }];
        if (show_images || show_candidates) {
          for (const s of subjects) {
            const { live, candidates } = subjectImages(exercise.images, s);
            const shown: [string, ExerciseImage[]][] = [];
            if (show_images) shown.push(["live", live]);
            if (show_candidates) shown.push(["candidate", candidates]);
            for (const [kind, list] of shown) {
              for (const img of list) {
                const d = describeImage(img);
                content.push({ type: "text", text: `${s} · ${kind} · ${d.frame} · ${img.id}` });
                content.push(await imageBlock(img.image_url, image_width));
              }
            }
          }
        }
        return { content };
      }),
  );
}

export const imagesModule: ToolkitModule = { name: "images", register };
