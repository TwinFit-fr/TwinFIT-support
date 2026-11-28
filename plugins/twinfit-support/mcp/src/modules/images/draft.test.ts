import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { draftErrorMessage, draftFrame } from "./draft.ts";
import { decodePng } from "./png.ts";
import { ID, fakeBackend, figure, pngOf, row, tempDir } from "./testing.ts";

const OK_BODY = {
  success: true,
  style_code: "TWINFIT",
  variants: [{ b64_png: pngOf(figure()).toString("base64") }, { b64_png: pngOf(figure(0, 0, true)).toString("base64") }],
  usage: { total_tokens: 10 },
  params: { model: "gpt-image-2.5-sunburst-2026-09-08", n: 2, size: "1024x1024", quality: "medium", output_format: "png", background: "transparent" },
  omitted_params: [{ param: "input_fidelity", value: "high", reason: "not supported" }],
  omitted_variants: 0,
};

function backendFor(fn: (body: Record<string, unknown>) => Response) {
  return fakeBackend({
    graphql: {
      PluginImagesGetImages: () => ({
        images_exercise_images: [row({ id: ID.start, file_id: "file-start", position: 0, active: true, review_status: "approved", drawing_id: ID.start })],
      }),
    },
    fn,
  });
}

test("images_draft_frame: resolves image ids to files, sends the prompt as is, writes PNGs and sidecars", async () => {
  const work = tempDir();
  const { backend, seen } = backendFor(() => Response.json(OK_BODY));
  const result = await draftFrame(backend, work, {
    exo_id: 18,
    subject: "man",
    position: 2,
    prompt: "Same man, arms fully bent.\nKeep the bench.",
    inputs: [ID.start, ID.ref],
    quality: "medium",
    preview_width: 64,
  });

  assert.deepEqual(seen[0], { kind: "graphql", op: "PluginImagesGetImages", variables: { ids: [ID.start, ID.ref] } });
  assert.deepEqual(seen[1], {
    kind: "function",
    url: "https://sub.functions.r.nhost.run/v1/admin-image-draft",
    body: { prompt: "Same man, arms fully bent.\nKeep the bench.", inputs: ["file-start", ID.ref], n: 2, quality: "medium" },
  });
  assert.equal(seen.length, 2, "nothing uploaded, nothing inserted");

  const summary = JSON.parse((result.content[0] as { text: string }).text);
  assert.equal(summary.files.length, 2);
  assert.equal(summary.params.quality, "medium");
  assert.deepEqual(summary.usage, { total_tokens: 10 });
  assert.deepEqual(summary.inputs, [
    { id: ID.start, kind: "image", file_id: "file-start", exercise: 18, subject: "man", frame: 0 },
    { id: ID.ref, kind: "file", file_id: ID.ref },
  ]);
  for (const [i, file] of summary.files.entries()) {
    assert.ok(file.path.startsWith(join(work, "18", "man")));
    assert.match(basename(file.path), new RegExp(`^\\d{8}-\\d{6}-end-v${i + 1}\\.png$`));
    assert.ok(readFileSync(file.path).equals(Buffer.from(OK_BODY.variants[i].b64_png, "base64")));
    const meta = JSON.parse(readFileSync(file.path.replace(/\.png$/, ".json"), "utf8"));
    assert.equal(meta.kind, "draft");
    assert.equal(meta.position, 2);
    assert.equal(meta.prompt, "Same man, arms fully bent.\nKeep the bench.");
    assert.equal(meta.model, "gpt-image-2.5-sunburst-2026-09-08");
    assert.equal(meta.style_code, "TWINFIT");
    assert.equal(meta.inputs[0].image.drawing_id, ID.start);
  }
  // text label + image per variant, previews downscaled
  assert.equal(result.content.length, 1 + 2 * 2);
  const preview = result.content[2] as { type: string; data: string; mimeType: string };
  assert.equal(preview.mimeType, "image/png");
  assert.equal(decodePng(Buffer.from(preview.data, "base64")).width, 64);
});

test("images_draft_frame: a Function error is mapped and nothing is written", async () => {
  const work = tempDir();
  const { backend } = backendFor(() =>
    Response.json({ success: false, error: "OpenAI is not configured", code: "openai_not_configured" }, { status: 503 }),
  );
  await assert.rejects(
    draftFrame(backend, work, { exo_id: 18, subject: "man", position: 0, prompt: "p", inputs: [ID.start] }),
    /no OpenAI key: OPENAI_API_KEY is not set/,
  );
  assert.equal(existsSync(join(work, "18")), false);
});

test("draftErrorMessage: the Function's codes in words", () => {
  const msg = (status: number, body: Record<string, unknown> | null, retryAfter: string | null = null) =>
    draftErrorMessage({ status, body, retryAfter });
  assert.match(msg(503, { code: "openai_busy" }, "20"), /rate limit.*retry after 20 s/);
  assert.match(msg(504, { code: "openai_timeout" }), /165 s/);
  assert.match(msg(422, { code: "openai_rejected", error: "safety system", openai_code: "moderation_blocked" }), /\[moderation_blocked\]: safety system.*fails the same way/);
  assert.match(msg(404, { code: "input_not_found", missing: ["a", "b"] }), /no file for these inputs: a, b/);
  assert.match(msg(400, { code: "input_not_allowed" }), /bucket exercise-images/);
  assert.match(msg(400, { code: "invalid_quality", qualities: ["low", "high"] }), /one of: low, high/);
  assert.match(msg(502, { code: "response_too_large" }), /n: 1/);
  assert.match(msg(503, { code: "openai_key_rejected" }), /refused the backend's key/);
  assert.match(msg(500, { code: "internal_error", error: "Internal server error" }), /internal error/);
  assert.match(msg(403, { success: false, error: "User role required" }), /staff or admin/);
  assert.match(msg(404, null), /no admin-image-draft Function.*2\.14\.0/);
});
