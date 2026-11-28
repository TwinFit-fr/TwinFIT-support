// The local work folder of the images tools: drafts, fixed copies and downloaded frames, each PNG
// with a JSON sidecar (`<name>.json`) that says where it comes from. Nothing here is uploaded
// until images_save_candidates is called for frames the product owner validated.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import type { Subject } from "./types.ts";

export const POSITION_SLUG: Record<number, string> = { 0: "start", 1: "mid", 2: "end" };

/** An input of a draft as sent to the Function: an exercise image (resolved to its file) or a Storage file. */
export type DraftInput = {
  id: string;
  kind: "image" | "file";
  file_id: string;
  /** Exercise images only. */
  image?: {
    exo_id: number;
    subject: Subject;
    /** The frame it is or was made for (position, else params.target_position). */
    frame: number | null;
    drawing_id: string;
    start_drawing_id: string | null;
  };
};

/** What the sidecar of a local frame records. */
export type FrameMeta = {
  /** draft: made by images_draft_frame; fix: a fixed copy (images_check_frames); stored: a stored frame downloaded. */
  kind: "draft" | "fix" | "stored";
  exo_id: number;
  subject: Subject;
  position: number;
  created_at: string;
  style_code: string | null;
  model: string | null;
  prompt: string | null;
  /** The Function's params actually sent (draft), or the stored frame's params (stored). */
  params: Record<string, unknown> | null;
  omitted_params?: unknown;
  usage: Record<string, unknown> | null;
  inputs: DraftInput[];
  variant?: number;
  /** stored, and fixes of a stored frame: the exercise image it is. */
  image_id?: string;
  file_id?: string;
  /** fix: the local file it was made from, and what was done. */
  fixed_from?: string;
  fixes?: Record<string, unknown>[];
};

/** `<work>/<exo>/<subject>/`, created when missing. */
export function exerciseDir(workDir: string, exoId: number, subject: Subject): string {
  const dir = join(workDir, String(exoId), subject);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** `20261128-214901` (UTC), sortable and safe in a file name. */
export function stamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

export function sidecarPath(pngPath: string): string {
  return join(dirname(pngPath), `${basename(pngPath, extname(pngPath))}.json`);
}

/** `path`, or `name-2.png`, `name-3.png`… when it exists: never overwrite a file. */
export function freePath(path: string): string {
  if (!existsSync(path)) return path;
  const ext = extname(path);
  const stem = path.slice(0, path.length - ext.length);
  for (let i = 2; ; i++) {
    const candidate = `${stem}-${i}${ext}`;
    if (!existsSync(candidate)) return candidate;
  }
}

/** Writes a PNG and its sidecar (when there is one) at a free path; returns the path used. */
export function writeFrame(path: string, png: Buffer, meta: FrameMeta | null): string {
  const target = freePath(path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, png, { flag: "wx" });
  if (meta) writeFileSync(sidecarPath(target), `${JSON.stringify(meta, null, 2)}\n`);
  return target;
}

/** The sidecar of a local frame, or null when it has none. */
export function readMeta(pngPath: string): FrameMeta | null {
  const path = sidecarPath(pngPath);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as FrameMeta;
}
