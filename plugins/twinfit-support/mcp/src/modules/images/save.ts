// images_save_candidates: uploads frames the product owner validated (seen animated in the /design
// preview) to Storage and inserts them as pending, inactive candidates, as Support's generation
// and frame-align do (src/lib/images/generate-frame.ts, src/app/api/images/align/route.ts).
// Publishing is a separate step (images_publish_sequence).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { z } from "zod";
import type { BackendClient } from "../../core/backend.ts";
import { safely, type ModuleContext } from "../../core/module.ts";
import { PluginImagesInsertCandidate, type ImageRow } from "../../graphql/operations.ts";
import { defaultStyle, frameOf, getExercise, imagesById, styleByCode, styleById } from "./data.ts";
import { decodePng } from "./png.ts";
import type { ExerciseImage, ImageStyle, Subject } from "./types.ts";
import { POSITION_SLUG, readMeta, type FrameMeta } from "./workdir.ts";

export const IMAGES_BUCKET = "exercise-images";
/** Marker in params of every row the plugin inserts. */
export const PLUGIN_MARKER = "twinfit-support-plugin";

export type SaveArgs = {
  validated_by_product_owner: boolean;
  exo_id: number;
  subject: Subject;
  frames: { path: string; position?: 0 | 1 | 2; start_image_id?: string }[];
};

/** What a Mid / End needs of its Start. */
type StartImage = Pick<ExerciseImage, "id" | "drawing_id">;

type Planned = {
  path: string;
  png: Buffer;
  meta: FrameMeta;
  position: number;
  /** The stored image a fixed copy was made from (frame-align), when it is one. */
  source: ImageRow | null;
  /** Mid / End: the Start it goes with: an existing image, or the Start saved in this call. */
  start: { image: StartImage; how: string } | { batch: true; how: string } | null;
};

export const NOT_VALIDATED_MESSAGE =
  "Refused: images_save_candidates is only for frames the product owner validated after seeing them animated in the /design preview (images skill). Nothing was uploaded. Show the preview, ask, and call again with validated_by_product_owner: true only after their explicit yes.";

/** Sum of the translate fixes of a fixed copy. */
function totalShift(fixes: Record<string, unknown>[] | undefined): { dx: number; dy: number } {
  let dx = 0;
  let dy = 0;
  for (const fix of fixes ?? []) {
    const t = fix.translate as { dx?: number; dy?: number } | undefined;
    dx += t?.dx ?? 0;
    dy += t?.dy ?? 0;
  }
  return { dx, dy };
}

/** The Start a drafted Mid / End was drawn on, from its first input (the frame it edited). */
function startFromInputs(meta: FrameMeta, images: ExerciseImage[], subject: Subject): ExerciseImage | null {
  const first = meta.inputs[0];
  if (!first?.image || first.image.exo_id !== meta.exo_id || first.image.subject !== subject) return null;
  const mine = images.filter((img) => img.subject === subject);
  if (first.image.frame === 0) return mine.find((img) => img.id === first.id) ?? null;
  const drawing = first.image.start_drawing_id;
  if (!drawing) return null;
  return (
    mine.find((img) => img.id === drawing) ??
    mine.find((img) => img.drawing_id === drawing && frameOf(img) === 0) ??
    null
  );
}

function storageName(style: ImageStyle, exoId: number, subject: Subject, position: number, when: number): string {
  // Same layout as Support's frameFileName (src/lib/images/reference.ts).
  return `styles/${style.code.toLowerCase()}/frames/exo_${exoId}/${subject}_p${position}_${when}.png`;
}

export async function saveCandidates(backend: BackendClient, args: SaveArgs): Promise<CallToolResult> {
  if (args.validated_by_product_owner !== true) throw new Error(NOT_VALIDATED_MESSAGE);

  // 1. Read and check every file before anything is uploaded.
  const read = args.frames.map((frame) => {
    if (!existsSync(frame.path)) throw new Error(`No file at ${frame.path}.`);
    const png = readFileSync(frame.path);
    decodePng(png, frame.path);
    const meta = readMeta(frame.path);
    if (!meta) {
      throw new Error(`${frame.path} has no sidecar (.json): only frames drafted by images_draft_frame or fixed by images_check_frames can be saved.`);
    }
    if (meta.kind === "stored") throw new Error(`${frame.path} is the stored image ${meta.image_id} as is: it is already a frame.`);
    if (meta.exo_id !== args.exo_id || meta.subject !== args.subject) {
      throw new Error(`${frame.path} was made for exercise #${meta.exo_id} ${meta.subject}, not #${args.exo_id} ${args.subject}.`);
    }
    return { frame, png, meta, position: frame.position ?? meta.position };
  });
  const positions = read.map((r) => r.position);
  if (new Set(positions).size !== positions.length) throw new Error("Two frames for the same position: save one validated frame per position.");

  // 2. The style: the drafts' style, or the stored source's for a fixed copy of a stored frame.
  const sourceIds = read.map((r) => r.meta.image_id).filter((id): id is string => Boolean(id));
  const sources = await imagesById(backend, sourceIds);
  const styleIds = new Set<string>();
  let style: ImageStyle | null = null;
  for (const r of read) {
    const source = r.meta.image_id ? sources.get(r.meta.image_id) : undefined;
    if (r.meta.image_id && !source) throw new Error(`${r.frame.path} was fixed from image ${r.meta.image_id}, which no longer exists.`);
    if (source) styleIds.add(source.style_id);
    else if (r.meta.style_code) {
      const s = await styleByCode(backend, r.meta.style_code);
      styleIds.add(s.id);
      style = s;
    }
  }
  if (styleIds.size > 1) throw new Error("These frames are of different image styles: save each style's sequence on its own.");
  if (!style) {
    const [id] = styleIds;
    style = id ? await styleById(backend, id) : await defaultStyle(backend);
  }
  const exercise = await getExercise(backend, args.exo_id, style.id);
  if (exercise.two_frames && positions.includes(1)) {
    throw new Error(`Exercise #${args.exo_id} uses two frames (Start + End): there is no Mid to save.`);
  }
  const images = exercise.images;

  // 3. The Start each Mid / End goes with (start_drawing_id), decided before any upload.
  const hasBatchStart = positions.includes(0);
  const plan: Planned[] = read
    .sort((a, b) => a.position - b.position)
    .map(({ frame, png, meta, position }) => {
      const source = meta.image_id ? (sources.get(meta.image_id) ?? null) : null;
      let start: Planned["start"] = null;
      if (position !== 0) {
        if (frame.start_image_id) {
          const image = images.find((img) => img.id === frame.start_image_id);
          if (!image || image.subject !== args.subject || frameOf(image) !== 0) {
            throw new Error(`start_image_id ${frame.start_image_id} is not a Start of exercise #${args.exo_id} ${args.subject} in style ${style.code}.`);
          }
          start = { image, how: "start_image_id" };
        } else if (hasBatchStart) {
          start = { batch: true, how: "the Start saved in this call" };
        } else if (source) {
          start = null; // frame-align copy: the backend keeps its source's Start
        } else {
          const image = startFromInputs(meta, images, args.subject);
          if (!image) {
            throw new Error(
              `${frame.path} (${POSITION_SLUG[position]}): cannot tell which Start it goes with. Pass start_image_id (the Start of the validated sequence), or save the new Start in the same call.`,
            );
          }
          start = { image, how: "the Start it was drafted from (input 1)" };
        }
      }
      return { path: frame.path, png, meta, position, source, start };
    });

  // 4. Upload and insert, Start first (its id is the guide of the Mid / End of this call).
  const createdBy = await backend.userId();
  const saved: Record<string, unknown>[] = [];
  let batchStart: StartImage | null = null;
  for (const item of plan) {
    const name = storageName(style, args.exo_id, args.subject, item.position, Date.now());
    const { id: fileId } = await backend.upload(IMAGES_BUCKET, item.png, { name, mimeType: "image/png" });
    const startImage = item.start && "image" in item.start ? item.start.image : item.start ? batchStart : null;
    const shift = totalShift(item.meta.fixes);
    const inputs = item.meta.inputs;
    const params: Record<string, unknown> = {
      ...(item.meta.params ?? {}),
      target_position: item.position,
      created_with: PLUGIN_MARKER,
      style_code: style.code,
      input_image_ids: inputs.filter((i) => i.kind === "image").map((i) => i.id),
      input_file_ids: inputs.map((i) => i.file_id),
      guide_image_id: item.position === 0 ? null : (startImage?.id ?? null),
      plugin_file: basename(item.path),
      ...(item.meta.omitted_params ? { omitted_params: item.meta.omitted_params } : {}),
      ...(item.meta.fixes?.length ? { plugin_fixes: item.meta.fixes } : {}),
      ...(item.source
        ? { frame_align: true, align_source_image_id: item.source.id, align_dx: shift.dx, align_dy: shift.dy, align_scale: 1 }
        : {}),
    };
    if (item.source) delete params.guide_image_id;
    let row: ImageRow;
    try {
      const data = await backend.graphql(PluginImagesInsertCandidate, {
        object: {
          style_id: style.id,
          exo_id: args.exo_id,
          subject: args.subject,
          file_id: fileId,
          image_url: backend.fileUrl(fileId),
          model: item.source ? "frame-align" : (item.meta.model ?? String(item.meta.params?.model ?? "unknown")),
          prompt: (item.source ? item.source.prompt : item.meta.prompt) ?? "",
          params,
          usage: item.source ? null : item.meta.usage,
          created_by: createdBy,
          position: null,
          active: false,
        },
      });
      row = data.insert_images_exercise_images_one;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `${item.path}: uploaded as Storage file ${fileId} but the candidate row was refused (${reason}). That file is unused; ${saved.length ? `already saved: ${saved.map((s) => s.id).join(", ")}.` : "nothing else was saved."}`,
      );
    }
    if (item.position === 0) batchStart = row;
    const expected = item.source ? item.source.start_drawing_id : (startImage?.drawing_id ?? null);
    saved.push({
      id: row.id,
      frame: POSITION_SLUG[item.position],
      path: item.path,
      file_id: row.file_id,
      image_url: row.image_url,
      review_status: row.review_status,
      active: row.active,
      drawing_id: row.drawing_id,
      start_drawing_id: row.start_drawing_id,
      ...(item.position !== 0
        ? {
            goes_with_start: startImage?.id ?? item.source?.start_drawing_id ?? null,
            start_from: item.start?.how ?? "the fixed frame's source",
            ...(expected && row.start_drawing_id !== expected
              ? { warning: `start_drawing_id is ${row.start_drawing_id}, expected ${expected}: publishing it with that Start will be refused.` }
              : {}),
          }
        : {}),
    });
  }

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            exo_id: args.exo_id,
            subject: args.subject,
            style: style.code,
            saved,
            next: "Candidates are pending and inactive: the app does not show them. Publish with images_publish_sequence only on the product owner's explicit yes.",
          },
          null,
          2,
        ),
      },
    ],
  };
}

export function registerSaveCandidates(server: McpServer, ctx: ModuleContext) {
  server.registerTool(
    "images_save_candidates",
    {
      title: "Save validated frames as candidates",
      description:
        "ONLY for frames the product owner validated after seeing them animated in the /design preview: never call it on your own judgment or from stills. Requires validated_by_product_owner: true. For each local PNG drafted (images_draft_frame) or fixed (images_check_frames): uploads it to Storage (bucket exercise-images, PNG as drafted) and inserts it as a pending, inactive candidate (position null) with the prompt, the style params used, the inputs and the Start a Mid / End goes with (start_drawing_id, derived by the backend from params.guide_image_id). The app shows nothing until images_publish_sequence.",
      inputSchema: {
        validated_by_product_owner: z
          .boolean()
          .describe("true only after the product owner's explicit yes on the animated /design preview of exactly these frames"),
        exo_id: z.number().int().positive(),
        subject: z.enum(["man", "woman"]),
        frames: z
          .array(
            z.object({
              path: z.string().min(1).describe("Local PNG from the work folder, with its .json sidecar"),
              position: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional().describe("Default: the position it was drafted for"),
              start_image_id: z
                .string()
                .uuid()
                .optional()
                .describe("Mid / End: the Start image of the validated sequence, when it is not saved in this call nor the frame it was drafted from"),
            }),
          )
          .min(1)
          .max(3),
      },
    },
    (args) => safely(() => saveCandidates(ctx.backend(), args as SaveArgs)),
  );
}
