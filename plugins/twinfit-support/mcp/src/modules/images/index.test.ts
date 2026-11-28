import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { BackendClient, backendUrls } from "../../core/backend.ts";
import { imagesModule } from "./index.ts";

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const STAFF = `${part({})}.${part({ "https://hasura.io/jwt/claims": { "x-hasura-allowed-roles": ["staff"] } })}.s`;

const STYLES = [
  { id: "style-b", code: "B", name: "B", published: false, is_default: false },
  { id: "style-t", code: "TWINFIT", name: "TwinFIT", published: true, is_default: true },
];

const img = (patch: Record<string, unknown>) => ({
  id: "x",
  exo_id: 18,
  subject: "man",
  file_id: "file-x",
  image_url: "https://sub.storage.r.nhost.run/v1/files/file-x",
  position: null,
  active: false,
  review_status: "pending",
  drawing_id: "x",
  start_drawing_id: null,
  created_at: "2026-11-28T10:00:00Z",
  params: null,
  ...patch,
});

const FRAMES = [
  img({ id: "s", file_id: "file-s", position: 0, active: true, review_status: "approved", drawing_id: "s" }),
  img({ id: "m", file_id: "file-m", position: 1, active: true, review_status: "approved", drawing_id: "m", start_drawing_id: "s" }),
  img({ id: "e", file_id: "file-e", position: 2, active: true, review_status: "approved", drawing_id: "e", start_drawing_id: "s" }),
  img({ id: "c", file_id: "file-c", params: { target_position: 2 }, start_drawing_id: "s" }),
];

/** A fake backend: answers each operation by name and serves Storage files. */
function fakeBackend() {
  const seen: { op?: string; variables?: unknown; url: string; role: string | null }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const role = new Headers(init.headers).get("x-hasura-role");
    if (url.includes("/files/")) {
      seen.push({ url, role });
      return new Response(new Uint8Array([7, 7]), { headers: { "content-type": "image/webp" } });
    }
    const { operationName, variables } = JSON.parse(String(init.body)) as { operationName: string; variables: unknown };
    seen.push({ op: operationName, variables, url, role });
    const data: Record<string, unknown> = {
      PluginImagesListStyles: { images_styles: STYLES },
      PluginImagesListExercises: {
        images_exercise_options: [{ exo_id: 18, two_frames: false }],
        catalog_exercises: [
          { exo_id: 18, display_name: "Reverse Lunge", active: true },
          { exo_id: 20, display_name: "Squat", active: true },
        ],
        images_exercise_images: FRAMES,
      },
      PluginImagesGetExercise: {
        images_exercise_options_by_pk: { two_frames: false },
        catalog_exercises: [
          { exo_id: 18, display_name: "Reverse Lunge", active: true, localizations: [{ locale: "en", description: "Step back." }] },
        ],
        images_exercise_images: FRAMES,
      },
    };
    return new Response(JSON.stringify({ data: data[operationName] }));
  }) as typeof fetch;
  const backend = new BackendClient(backendUrls("sub", "r"), { token: async () => STAFF, invalidate() {} }, fetchImpl);
  return { backend, seen };
}

type Handler = (args: Record<string, unknown>) => Promise<CallToolResult>;

function tools(backend: BackendClient): Record<string, Handler> {
  const handlers: Record<string, Handler> = {};
  const server = {
    registerTool(name: string, _config: unknown, handler: Handler) {
      handlers[name] = handler;
    },
  } as unknown as McpServer;
  imagesModule.register(server, { backend: () => backend, workDir: () => "/nonexistent-work-dir" });
  return handlers;
}

const textOf = (result: CallToolResult, i = 0) => {
  const block = result.content[i];
  assert.equal(block.type, "text");
  return JSON.parse((block as { text: string }).text);
};

test("images_list_exercises: default style, board summaries and filters", async () => {
  const { backend, seen } = fakeBackend();
  const result = await tools(backend).images_list_exercises({ review: "pending", limit: 50 });
  assert.equal(result.isError, undefined);
  assert.deepEqual(textOf(result), {
    style: { code: "TWINFIT", published: true },
    total: 2,
    matching: 1,
    exercises: [
      {
        exo_id: 18,
        name: "Reverse Lunge",
        frames: "Start + Mid + End",
        status: "partial",
        in_app: { man: "published", woman: "empty" },
        review_counts: { pending: 1, approved: 3, rejected: 0 },
      },
    ],
  });
  assert.deepEqual(seen.map((s) => [s.op, s.role]), [
    ["PluginImagesListStyles", "staff"],
    ["PluginImagesListExercises", "staff"],
  ]);
  assert.deepEqual(seen[1].variables, { styleId: "style-t" });
});

test("images_get_exercise: live frames, candidates, app loop and images from Storage", async () => {
  const { backend, seen } = fakeBackend();
  const result = await tools(backend).images_get_exercise({
    exo_id: 18,
    subject: "man",
    show_images: true,
    show_candidates: true,
    image_width: 256,
  });
  const summary = textOf(result);
  assert.equal(summary.description, "Step back.");
  assert.equal(summary.app_loop, "Start 600 ms -> Mid 300 ms -> End 600 ms -> Mid 300 ms");
  assert.equal(summary.subjects[0].in_app, "published");
  assert.deepEqual(summary.subjects[0].live.map((d: { id: string; frame: string }) => `${d.id}:${d.frame}`), ["s:Start", "m:Mid", "e:End"]);
  assert.deepEqual(summary.subjects[0].candidates.map((d: { id: string; frame: string }) => `${d.id}:${d.frame}`), ["c:End"]);

  // label + image for each of the 3 live frames and the candidate
  assert.equal(result.content.length, 1 + 4 * 2);
  assert.deepEqual(result.content[1], { type: "text", text: "man · live · Start · s" });
  assert.deepEqual(result.content[2], { type: "image", data: Buffer.from([7, 7]).toString("base64"), mimeType: "image/webp" });
  const files = seen.filter((s) => !s.op);
  assert.equal(files[0].url, "https://sub.storage.r.nhost.run/v1/files/file-s?w=256&q=80");
  assert.ok(files.every((f) => f.role === "staff"));
  assert.deepEqual(seen.find((s) => s.op === "PluginImagesGetExercise")?.variables, { exoId: 18, styleId: "style-t" });
});

test("images_get_exercise: an unknown exercise is a readable tool error", async () => {
  const { backend } = fakeBackend();
  const handlers = tools(backend);
  const original = backend.graphql.bind(backend);
  backend.graphql = (async (op: { name: string }, ...rest: unknown[]) => {
    const data = (await (original as (...a: unknown[]) => Promise<Record<string, unknown>>)(op, ...rest));
    return op.name === "PluginImagesGetExercise" ? { ...data, catalog_exercises: [] } : data;
  }) as typeof backend.graphql;
  const result = await handlers.images_get_exercise({ exo_id: 999, show_images: false, show_candidates: false, image_width: 384 });
  assert.equal(result.isError, true);
  assert.match((result.content[0] as { text: string }).text, /Exercise #999 not found/);
});

test("the images module registers the draft, check, save and publish tools with their guard rails", () => {
  const configs: Record<string, { description: string; inputSchema: Record<string, unknown> }> = {};
  const server = {
    registerTool(name: string, config: { description: string; inputSchema: Record<string, unknown> }) {
      configs[name] = config;
    },
  } as unknown as McpServer;
  imagesModule.register(server, { backend: () => { throw new Error("unused"); }, workDir: () => "/unused" });
  assert.deepEqual(Object.keys(configs).sort(), [
    "images_check_frames",
    "images_draft_frame",
    "images_get_exercise",
    "images_list_exercises",
    "images_publish_sequence",
    "images_save_candidates",
  ]);
  assert.match(configs.images_save_candidates.description, /ONLY for frames the product owner validated/);
  assert.ok("validated_by_product_owner" in configs.images_save_candidates.inputSchema);
  assert.match(configs.images_publish_sequence.description, /ONLY on the product owner's explicit yes/);
  assert.match(configs.images_draft_frame.description, /Stores nothing/);
});
