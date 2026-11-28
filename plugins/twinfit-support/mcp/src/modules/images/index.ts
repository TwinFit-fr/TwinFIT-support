import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { BackendClient } from "../../core/backend.ts";
import { jsonResult, safely, type ModuleContext, type ToolkitModule } from "../../core/module.ts";
import { PluginImagesGetExercise, PluginImagesListExercises, PluginImagesListStyles } from "../../graphql/operations.ts";
import { SUBJECTS, buildBoard, englishDescription, toBoardItem } from "./board.ts";
import { POSITION_LABEL, describeImage, matchesFilters, playback, subjectImages, summarize } from "./frames.ts";
import type { ExerciseImage, ExerciseImageDetail, ImageStyle } from "./types.ts";

/** The default style (`is_default`), else the first by code. */
async function defaultStyle(backend: BackendClient): Promise<ImageStyle> {
  const { images_styles: styles } = await backend.graphql(PluginImagesListStyles);
  const style = styles.find((s) => s.is_default) ?? styles[0];
  if (!style) throw new Error("The backend has no image style.");
  return style;
}

async function getExercise(backend: BackendClient, exoId: number, styleId: string): Promise<ExerciseImageDetail> {
  const data = await backend.graphql(PluginImagesGetExercise, { exoId, styleId });
  const exercise = data.catalog_exercises[0];
  if (!exercise) throw new Error(`Exercise #${exoId} not found in the catalog.`);
  const images = data.images_exercise_images;
  const description = englishDescription(exercise.localizations) || null;
  return {
    ...toBoardItem(exercise, images, data.images_exercise_options_by_pk?.two_frames, description),
    images,
  };
}

/** The image as an MCP image block, downloaded from Storage and resized by it so the agent can look at it. */
async function imageBlock(
  backend: BackendClient,
  image: ExerciseImage,
  width: number,
): Promise<CallToolResult["content"][number]> {
  try {
    const { bytes, mimeType } = await backend.file(image.file_id, { w: width, q: 80 });
    return { type: "image", data: bytes.toString("base64"), mimeType: mimeType.startsWith("image/") ? mimeType : "image/webp" };
  } catch (error) {
    return { type: "text", text: `(image not readable: ${error instanceof Error ? error.message : String(error)})` };
  }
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
        const backend = ctx.backend();
        const style = await defaultStyle(backend);
        const exercises = buildBoard(await backend.graphql(PluginImagesListExercises, { styleId: style.id }));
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
        const backend = ctx.backend();
        const style = await defaultStyle(backend);
        const exercise = await getExercise(backend, exo_id, style.id);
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
                content.push(await imageBlock(backend, img, image_width));
              }
            }
          }
        }
        return { content };
      }),
  );
}

export const imagesModule: ToolkitModule = { name: "images", register };
