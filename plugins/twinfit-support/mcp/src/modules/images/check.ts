// images_check_frames: local pixel checks of a sequence (transparency, floor shadow, static region
// against the Start) and optional fixes written to NEW local files. Inputs are never overwritten,
// and nothing is uploaded.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { z } from "zod";
import type { BackendClient } from "../../core/backend.ts";
import { safely, type ModuleContext } from "../../core/module.ts";
import {
  floorShadow,
  removeFloorShadow,
  staticShift,
  translate,
  transparency,
  type StaticRegion,
} from "./analysis.ts";
import { frameOf, imagesById } from "./data.ts";
import { decodePng, downscale, encodePng, isPng, type Rgba } from "./png.ts";
import { POSITION_SLUG, exerciseDir, readMeta, writeFrame, type FrameMeta } from "./workdir.ts";

export type CheckArgs = {
  frames: { path?: string; image_id?: string }[];
  static_band?: "bottom" | "top" | "left" | "right";
  band_size?: number;
  static_box?: { x: number; y: number; width: number; height: number };
  max_shift?: number;
  fixes?: { frame: number; translate?: { dx: number; dy: number }; remove_shadow?: boolean }[];
  preview_width?: number;
};

type Loaded = { source: string; path: string; image: Rgba; meta: FrameMeta | null };

/** A stored frame as a local PNG: downloaded once from Storage converted to PNG (`f=png`), then reused. */
async function loadStored(backend: BackendClient, workDir: string, imageId: string): Promise<Loaded> {
  const row = (await imagesById(backend, [imageId])).get(imageId);
  if (!row) throw new Error(`No exercise image has the id ${imageId}.`);
  const position = frameOf(row);
  const path = join(exerciseDir(workDir, row.exo_id, row.subject), `stored-${POSITION_SLUG[position ?? -1] ?? "frame"}-${row.id}.png`);
  const meta: FrameMeta = {
    kind: "stored",
    exo_id: row.exo_id,
    subject: row.subject,
    position: position ?? 0,
    created_at: row.created_at,
    style_code: null,
    model: row.model,
    prompt: row.prompt,
    params: row.params,
    usage: null,
    inputs: [],
    image_id: row.id,
    file_id: row.file_id,
  };
  if (existsSync(path)) return { source: `image ${imageId}`, path, image: decodePng(readFileSync(path), path), meta };
  const { bytes } = await backend.file(row.file_id, { f: "png" });
  if (!isPng(bytes)) {
    throw new Error(`Storage did not convert image ${imageId} to PNG (f=png): the project's Storage is older than the plugin expects.`);
  }
  const image = decodePng(bytes, `Image ${imageId}`);
  return { source: `image ${imageId}`, path: writeFrame(path, bytes, meta), image, meta };
}

function loadLocal(path: string): Loaded {
  if (!existsSync(path)) throw new Error(`No file at ${path}.`);
  return { source: path, path, image: decodePng(readFileSync(path), path), meta: readMeta(path) };
}

function staticRegion(args: CheckArgs): StaticRegion | null {
  if (args.static_box) return { box: args.static_box };
  if (args.static_band) return { band: args.static_band, size: args.band_size ?? 0.2 };
  return null;
}

export async function checkFrames(backend: () => BackendClient, workDir: string, args: CheckArgs): Promise<CallToolResult> {
  for (const frame of args.frames) {
    if (Boolean(frame.path) === Boolean(frame.image_id)) throw new Error("Each frame is either a local path or an image_id, not both.");
  }
  const loaded: Loaded[] = [];
  for (const frame of args.frames) {
    loaded.push(frame.path ? loadLocal(frame.path) : await loadStored(backend(), workDir, frame.image_id as string));
  }
  const region = staticRegion(args);
  const start = loaded[0];

  const reports = loaded.map((frame, index) => ({
    index,
    role: index === 0 ? "reference (Start)" : "frame",
    source: frame.source,
    path: frame.path,
    size: `${frame.image.width}×${frame.image.height}`,
    transparency: transparency(frame.image),
    floor_shadow: floorShadow(frame.image),
    static_shift: region && index > 0 ? staticShift(start.image, frame.image, region, args.max_shift ?? 48) : undefined,
  }));

  const previews: CallToolResult["content"] = [];
  const written: { frame: number; path: string; applied: Record<string, unknown>[]; saveable: boolean }[] = [];
  for (const fix of args.fixes ?? []) {
    const frame = loaded[fix.frame];
    if (!frame) throw new Error(`fixes: there is no frame ${fix.frame} (frames are numbered from 0).`);
    if (!fix.translate && !fix.remove_shadow) continue;
    let image = frame.image;
    const applied: Record<string, unknown>[] = [];
    if (fix.remove_shadow) {
      const result = removeFloorShadow(image);
      image = result.image;
      applied.push({ remove_shadow: { cleared_pixels: result.cleared } });
    }
    if (fix.translate && (fix.translate.dx || fix.translate.dy)) {
      image = translate(image, fix.translate.dx, fix.translate.dy);
      applied.push({ translate: { dx: fix.translate.dx, dy: fix.translate.dy } });
    }
    const meta: FrameMeta | null = frame.meta
      ? {
          ...frame.meta,
          kind: "fix",
          created_at: new Date().toISOString(),
          fixed_from: frame.path,
          fixes: [...(frame.meta.fixes ?? []), ...applied],
        }
      : null;
    const dir = frame.meta ? exerciseDir(workDir, frame.meta.exo_id, frame.meta.subject) : dirname(frame.path);
    const target = join(dir, `${basename(frame.path, extname(frame.path))}-fixed.png`);
    const path = writeFrame(target, encodePng(image), meta);
    written.push({ frame: fix.frame, path, applied, saveable: meta != null });
    previews.push({ type: "text", text: `fixed frame ${fix.frame} · ${path}` });
    previews.push({ type: "image", data: encodePng(downscale(image, args.preview_width ?? 512)).toString("base64"), mimeType: "image/png" });
  }

  const summary = {
    static_region: region ?? "not given: no shift check (name a band or a box of the static support or the planted feet)",
    frames: reports,
    fixes: written,
    note: "static_shift.dx/dy is how far the static region moved against the Start; apply static_shift.correction as a translate fix only to frames with no equipment in that region (otherwise regenerate). Fixed files are new local files; frames without a sidecar cannot be saved as candidates.",
  };
  return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }, ...previews] };
}

export function registerCheckFrames(server: McpServer, ctx: ModuleContext) {
  server.registerTool(
    "images_check_frames",
    {
      title: "Check and fix frames locally",
      description:
        "Checks a sequence of frames locally (pure JS, nothing uploaded): per frame the background transparency (corner alpha), a floor shadow (semi-transparent pixels near the floor that touch no solid pixel) and, with a static region (a band such as bottom for planted feet, or a box around a machine), how far that region moved against the first frame (the Start), with the best dx/dy. Frames are local PNG paths (drafts) or exercise image ids (downloaded as PNG to the work folder). Optional fixes write NEW local files (translate by dx/dy, remove the floor shadow); inputs are never overwritten.",
      inputSchema: {
        frames: z
          .array(z.object({ path: z.string().optional(), image_id: z.string().uuid().optional() }))
          .min(1)
          .max(6)
          .describe("The first frame is the reference (the Start); each is a local PNG path or an exercise image id"),
        static_band: z.enum(["bottom", "top", "left", "right"]).optional().describe("A band along one side that must not move"),
        band_size: z.number().min(0.02).max(0.9).default(0.2).describe("Band thickness, fraction of the image"),
        static_box: z
          .object({
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            width: z.number().min(0).max(1),
            height: z.number().min(0).max(1),
          })
          .optional()
          .describe("A box that must not move (fractions of the image), e.g. around a machine; wins over static_band"),
        max_shift: z.number().int().min(1).max(200).default(48).describe("Largest shift searched, in pixels"),
        fixes: z
          .array(
            z.object({
              frame: z.number().int().min(0),
              translate: z.object({ dx: z.number().int(), dy: z.number().int() }).optional(),
              remove_shadow: z.boolean().optional(),
            }),
          )
          .optional()
          .describe("Fixes to write as new files: frame index, translate by dx/dy pixels, remove the floor shadow"),
        preview_width: z.number().int().min(128).max(1024).default(512),
      },
    },
    (args) => safely(() => checkFrames(() => ctx.backend(), ctx.workDir(), args as CheckArgs)),
  );
}
