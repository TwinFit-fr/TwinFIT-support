// Test helpers of the images tools: a fake backend (GraphQL by operation name, Storage, Functions)
// and synthetic PNG frames. Used by the *.test.ts files only.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BackendClient, backendUrls } from "../../core/backend.ts";
import { blank, encodePng, type Rgba } from "./png.ts";

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An unsigned staff JWT with a user id. */
export const STAFF_TOKEN = `${part({})}.${part({
  "https://hasura.io/jwt/claims": { "x-hasura-allowed-roles": ["staff"], "x-hasura-user-id": "user-1" },
})}.s`;

export type Seen =
  | { kind: "graphql"; op: string; variables: Record<string, unknown> }
  | { kind: "function"; url: string; body: Record<string, unknown> }
  | { kind: "upload"; url: string; bucket: string; name: string; type: string; bytes: Buffer }
  | { kind: "file"; url: string };

export type FakeHandlers = {
  graphql?: Record<string, (variables: Record<string, unknown>) => unknown>;
  fn?: (body: Record<string, unknown>) => Response;
  file?: (url: string) => Response;
  upload?: (n: number) => Response;
};

export function fakeBackend(handlers: FakeHandlers) {
  const seen: Seen[] = [];
  let uploads = 0;
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    if (url.includes(".functions.")) {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      seen.push({ kind: "function", url, body });
      return handlers.fn ? handlers.fn(body) : new Response("{}", { status: 500 });
    }
    if (url.endsWith("/v1/files") && init.method === "POST") {
      const form = init.body as FormData;
      const file = form.get("file[]") as File;
      seen.push({
        kind: "upload",
        url,
        bucket: String(form.get("bucket-id")),
        name: file.name,
        type: file.type,
        bytes: Buffer.from(await file.arrayBuffer()),
      });
      uploads++;
      return handlers.upload ? handlers.upload(uploads) : Response.json({ processedFiles: [{ id: `file-new-${uploads}` }] }, { status: 201 });
    }
    if (url.includes("/files/")) {
      seen.push({ kind: "file", url });
      return handlers.file ? handlers.file(url) : new Response("missing", { status: 404 });
    }
    const { operationName, variables } = JSON.parse(String(init.body)) as { operationName: string; variables: Record<string, unknown> };
    seen.push({ kind: "graphql", op: operationName, variables });
    const handler = handlers.graphql?.[operationName];
    if (!handler) return Response.json({ errors: [{ message: `unexpected operation ${operationName}` }] });
    try {
      return Response.json({ data: handler(variables) });
    } catch (error) {
      return Response.json({ errors: [{ message: "database query error", extensions: { internal: { error: { message: (error as Error).message } } } }] });
    }
  }) as typeof fetch;
  const backend = new BackendClient(backendUrls("sub", "r"), { token: async () => STAFF_TOKEN, invalidate() {} }, fetchImpl);
  return { backend, seen };
}

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "twinfit-images-"));
}

/** A transparent image with opaque rectangles (color + alpha). */
export function frame(
  width: number,
  height: number,
  rects: { x: number; y: number; w: number; h: number; alpha?: number; rgb?: [number, number, number] }[],
): Rgba {
  const image = blank(width, height);
  for (const r of rects) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = (y * width + x) * 4;
        const [red, green, blue] = r.rgb ?? [40, 40, 40];
        image.data[i] = red;
        image.data[i + 1] = green;
        image.data[i + 2] = blue;
        image.data[i + 3] = r.alpha ?? 255;
      }
    }
  }
  return image;
}

export const pngOf = (image: Rgba) => encodePng(image);

/** A standing figure on a platform: the platform (static support) and the body above it. */
export function figure(dx = 0, dy = 0, armUp = false): Rgba {
  return frame(200, 200, [
    { x: 40 + dx, y: 170 + dy, w: 120, h: 14 }, // platform
    { x: 80 + dx, y: 150 + dy, w: 12, h: 20 }, // left foot
    { x: 108 + dx, y: 150 + dy, w: 12, h: 20 }, // right foot
    { x: 78, y: 60, w: 44, h: 90 }, // body (moves freely)
    armUp ? { x: 122, y: 20, w: 10, h: 50 } : { x: 122, y: 70, w: 10, h: 50 },
  ]);
}

export const IMAGE_ROW = {
  id: "img",
  style_id: "style-t",
  exo_id: 18,
  subject: "man",
  file_id: "file",
  image_url: "https://sub.storage.r.nhost.run/v1/files/file",
  position: null,
  active: false,
  review_status: "pending",
  drawing_id: "img",
  start_drawing_id: null,
  model: "gpt-image-2.5-sunburst-2026-09-08",
  prompt: "old prompt",
  params: null,
  created_at: "2026-11-28T10:00:00Z",
};

export const row = (patch: Record<string, unknown>) => ({ ...IMAGE_ROW, ...patch });

export const STYLES = [
  { id: "style-b", code: "B", name: "B", published: false, is_default: false },
  { id: "style-t", code: "TWINFIT", name: "TwinFIT", published: true, is_default: true },
];

// Real-looking uuids for the schema-validated tool arguments.
export const ID = {
  start: "00000000-0000-4000-8000-000000000001",
  mid: "00000000-0000-4000-8000-000000000002",
  end: "00000000-0000-4000-8000-000000000003",
  newStart: "00000000-0000-4000-8000-000000000011",
  newEnd: "00000000-0000-4000-8000-000000000013",
  ref: "00000000-0000-4000-8000-0000000000aa",
};
