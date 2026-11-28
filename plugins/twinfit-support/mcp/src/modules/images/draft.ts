// images_draft_frame: one frame drafted by the backend Function admin-image-draft (OpenAI image
// edit with the default style's params, the agent's prompt as is). The variants are written to
// the local work folder only: nothing is stored in Storage or the database.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { join } from "node:path";
import { z } from "zod";
import type { BackendClient, FunctionResponse } from "../../core/backend.ts";
import { safely, type ModuleContext } from "../../core/module.ts";
import { frameOf, imagesById } from "./data.ts";
import { decodePng, downscale, encodePng } from "./png.ts";
import type { Subject } from "./types.ts";
import { POSITION_SLUG, exerciseDir, stamp, writeFrame, type DraftInput } from "./workdir.ts";

export const DRAFT_FUNCTION = "admin-image-draft";
/** The Function gives up on OpenAI after 165 s (Functions timeout 180 s); wait a little longer. */
const DRAFT_TIMEOUT_MS = 200_000;

export type DraftArgs = {
  exo_id: number;
  subject: Subject;
  position: 0 | 1 | 2;
  prompt: string;
  inputs: string[];
  n?: 1 | 2;
  quality?: string;
  preview_width?: number;
};

type DraftBody = {
  success?: boolean;
  style_code?: string;
  variants?: { b64_png?: string }[];
  usage?: Record<string, unknown> | null;
  params?: Record<string, unknown>;
  omitted_params?: unknown;
  omitted_variants?: number;
  error?: string;
  code?: string;
  missing?: string[];
  qualities?: string[];
  openai_code?: string;
};

/** The Function's error in words an agent can act on (contract: API_FUNCTIONS_CONTRACT.md, admin-image-draft). */
export function draftErrorMessage(res: FunctionResponse): string {
  const body = (res.body ?? {}) as DraftBody;
  const said = body.error ? ` (${body.error})` : "";
  const nothing = "Nothing was generated or stored.";
  switch (body.code) {
    case "openai_not_configured":
      return `The backend has no OpenAI key: OPENAI_API_KEY is not set (a local stack with the dummy key, or the Nhost secret is missing). ${nothing}`;
    case "openai_key_rejected":
      return `OpenAI refused the backend's key (OPENAI_API_KEY): it must be replaced in the Nhost secrets by an admin. ${nothing}`;
    case "openai_busy":
      return `OpenAI's rate limit was hit${res.retryAfter ? `; retry after ${res.retryAfter} s` : "; retry in a minute"}. ${nothing}`;
    case "openai_timeout":
      return `OpenAI did not answer within the backend's 165 s limit. Retry, ask for n: 1, or a lower quality. ${nothing}`;
    case "openai_rejected":
      return `OpenAI refused the request${body.openai_code ? ` [${body.openai_code}]` : ""}: ${body.error ?? "no reason given"}. Retrying the same prompt and inputs fails the same way: change the prompt (moderation) or the inputs.`;
    case "openai_no_image":
    case "openai_unavailable":
      return `OpenAI failed or returned no image${said}. Retry.`;
    case "response_too_large":
      return `A generated image is larger than a Function response may be (6 MB)${said}. Retry with n: 1.`;
    case "input_not_found":
      return `Storage has no file for these inputs: ${(body.missing ?? []).join(", ") || "(not listed)"}. Pass exercise image ids or Storage file ids that exist.`;
    case "input_not_allowed":
      return `An input is not a file of bucket exercise-images${said}. Only frames, character sheets, supports, equipment, style references and logos can be inputs.`;
    case "input_unsupported_type":
      return `An input is not a PNG, WebP or JPEG image${said}.`;
    case "inputs_too_large":
      return `The inputs weigh more than 50 MiB together${said}. Send fewer references.`;
    case "invalid_quality":
      return `This quality is not accepted by the style's model${body.qualities?.length ? `; use one of: ${body.qualities.join(", ")}` : ""}${said}.`;
    case "invalid_prompt":
    case "invalid_inputs":
    case "invalid_n":
    case "invalid_style_code":
    case "invalid_json":
      return `The draft request was refused [${body.code}]${said}. ${nothing}`;
    case "style_not_found":
    case "style_invalid":
      return `The image style cannot be used [${body.code}]${said}: check the default style's params in Support.`;
    case "storage_unavailable":
      return `The backend could not download the inputs from Storage${said}. Retry.`;
    case "internal_error":
      return `The backend failed (internal error; the detail is in the Function's log). Retry once, then report it.`;
  }
  if (res.status === 401) return "The backend refused the staff token (401): run the plugin's login again.";
  if (res.status === 403) return "Drafting frames needs a staff or admin account (403).";
  if (res.status === 404 && !res.body) {
    return `The backend has no ${DRAFT_FUNCTION} Function (404): it ships with backend 2.14.0, which is not deployed on this project yet.`;
  }
  return `${DRAFT_FUNCTION} failed: HTTP ${res.status}${said}.`;
}

/**
 * Resolves the inputs: exercise image ids become their Storage file ids, any other id is sent as a
 * Storage file id. Order is kept (the frame to edit first).
 */
export async function resolveInputs(backend: BackendClient, ids: string[]): Promise<DraftInput[]> {
  const images = await imagesById(backend, ids);
  return ids.map((id) => {
    const image = images.get(id);
    if (!image) return { id, kind: "file", file_id: id };
    return {
      id,
      kind: "image",
      file_id: image.file_id,
      image: {
        exo_id: image.exo_id,
        subject: image.subject,
        frame: frameOf(image),
        drawing_id: image.drawing_id,
        start_drawing_id: image.start_drawing_id,
      },
    };
  });
}

export async function draftFrame(backend: BackendClient, workDir: string, args: DraftArgs): Promise<CallToolResult> {
  const inputs = await resolveInputs(backend, args.inputs);
  const fileIds = inputs.map((input) => input.file_id);
  if (new Set(fileIds).size !== fileIds.length) {
    throw new Error("Two inputs are the same Storage file: send each image once.");
  }
  const request: Record<string, unknown> = { prompt: args.prompt, inputs: fileIds, n: args.n ?? 2 };
  if (args.quality) request.quality = args.quality;

  const res = await backend.callFunction(DRAFT_FUNCTION, request, DRAFT_TIMEOUT_MS);
  const body = (res.body ?? {}) as DraftBody;
  if (res.status !== 200 || body.success !== true || !Array.isArray(body.variants)) throw new Error(draftErrorMessage(res));
  if (!body.variants.length) throw new Error(`${DRAFT_FUNCTION} returned no variant. Retry.`);

  const dir = exerciseDir(workDir, args.exo_id, args.subject);
  const when = new Date();
  const files: { variant: number; path: string; width: number; height: number; bytes: number }[] = [];
  const content: CallToolResult["content"] = [];
  for (const [i, variant] of body.variants.entries()) {
    const png = Buffer.from(variant.b64_png ?? "", "base64");
    const image = decodePng(png, `Variant ${i + 1}`);
    const path = writeFrame(join(dir, `${stamp(when)}-${POSITION_SLUG[args.position]}-v${i + 1}.png`), png, {
      kind: "draft",
      exo_id: args.exo_id,
      subject: args.subject,
      position: args.position,
      created_at: when.toISOString(),
      style_code: body.style_code ?? null,
      model: typeof body.params?.model === "string" ? body.params.model : null,
      prompt: args.prompt,
      params: body.params ?? null,
      omitted_params: body.omitted_params ?? [],
      usage: body.usage ?? null,
      inputs,
      variant: i + 1,
    });
    files.push({ variant: i + 1, path, width: image.width, height: image.height, bytes: png.length });
    content.push({ type: "text", text: `variant ${i + 1} · ${path}` });
    content.push({ type: "image", data: encodePng(downscale(image, args.preview_width ?? 512)).toString("base64"), mimeType: "image/png" });
  }

  const summary = {
    exo_id: args.exo_id,
    subject: args.subject,
    frame: POSITION_SLUG[args.position],
    style_code: body.style_code ?? null,
    files,
    params: body.params ?? null,
    omitted_params: body.omitted_params ?? [],
    omitted_variants: body.omitted_variants ?? 0,
    usage: body.usage ?? null,
    inputs: inputs.map((input) => ({
      id: input.id,
      kind: input.kind,
      file_id: input.file_id,
      ...(input.image ? { exercise: input.image.exo_id, subject: input.image.subject, frame: input.image.frame } : {}),
    })),
    stored: "nothing: local files only, until the product owner validates them in the animated /design preview",
  };
  return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }, ...content] };
}

export function registerDraftFrame(server: McpServer, ctx: ModuleContext) {
  server.registerTool(
    "images_draft_frame",
    {
      title: "Draft an exercise frame",
      description:
        "Drafts one frame (Start, Mid or End) of an exercise with the backend's image edit (OpenAI, the default style's params; the prompt is sent exactly as given, nothing is added). Inputs are exercise image ids or Storage file ids, in order: the frame to edit first, then the references. Writes each variant as a PNG (with a JSON sidecar) to the local work folder and returns them as images with their paths, the params used and the usage. Stores nothing in Storage or the database. Each call is billed by OpenAI and takes 30-90 s. Follow the images skill before calling it.",
      inputSchema: {
        exo_id: z.number().int().positive(),
        subject: z.enum(["man", "woman"]),
        position: z.union([z.literal(0), z.literal(1), z.literal(2)]).describe("0 Start, 1 Mid, 2 End"),
        prompt: z.string().min(1).max(32000).describe("Sent to the image model exactly as given"),
        inputs: z
          .array(z.string().uuid())
          .min(1)
          .max(16)
          .describe("Exercise image ids or Storage file ids (bucket exercise-images): the frame to edit first, then references"),
        n: z.union([z.literal(1), z.literal(2)]).optional().describe("Variants, default 2"),
        quality: z.string().optional().describe("Overrides the style's quality for this call only (low, medium, high…)"),
        preview_width: z.number().int().min(128).max(1024).default(512).describe("Width of the returned previews; the files keep full size"),
      },
    },
    (args) => safely(() => draftFrame(ctx.backend(), ctx.workDir(), args as DraftArgs)),
  );
}
