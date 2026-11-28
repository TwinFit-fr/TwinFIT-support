import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { NOT_VALIDATED_MESSAGE, saveCandidates } from "./save.ts";
import { ID, STYLES, fakeBackend, figure, pngOf, row, tempDir, type Seen } from "./testing.ts";
import { writeFrame, type DraftInput, type FrameMeta } from "./workdir.ts";

const LIVE = [
  row({ id: ID.start, file_id: "file-start", position: 0, active: true, review_status: "approved", drawing_id: ID.start }),
  row({ id: ID.end, file_id: "file-end", position: 2, active: true, review_status: "approved", drawing_id: ID.end, start_drawing_id: ID.start, prompt: "end prompt", params: { quality: "low", target_position: 2 } }),
];

const startInput: DraftInput = {
  id: ID.start,
  kind: "image",
  file_id: "file-start",
  image: { exo_id: 18, subject: "man", frame: 0, drawing_id: ID.start, start_drawing_id: null },
};

function draft(work: string, name: string, patch: Partial<FrameMeta>): string {
  return writeFrame(join(work, "18", "man", name), pngOf(figure()), {
    kind: "draft",
    exo_id: 18,
    subject: "man",
    position: 2,
    created_at: "2026-11-28T10:00:00Z",
    style_code: "TWINFIT",
    model: "gpt-image-2.5-sunburst-2026-09-08",
    prompt: "the agent's prompt",
    params: { model: "gpt-image-2.5-sunburst-2026-09-08", size: "1024x1024", quality: "low", background: "transparent", output_format: "png" },
    omitted_params: [],
    usage: { total_tokens: 5 },
    inputs: [startInput, { id: ID.ref, kind: "file", file_id: ID.ref }],
    variant: 1,
    ...patch,
  });
}

/** The fake backend, with an insert that derives drawing ids as the backend trigger does. */
function backendForSave(twoFrames = true) {
  const inserted: Record<string, unknown>[] = [];
  const all = [...LIVE];
  const fake = fakeBackend({
    graphql: {
      PluginImagesListStyles: () => ({ images_styles: STYLES }),
      PluginImagesGetExercise: () => ({
        images_exercise_options_by_pk: { two_frames: twoFrames },
        catalog_exercises: [{ exo_id: 18, display_name: "Curl", active: true, localizations: [] }],
        images_exercise_images: LIVE,
      }),
      PluginImagesGetImages: (v) => ({ images_exercise_images: all.filter((r) => (v.ids as string[]).includes(r.id)) }),
      PluginImagesInsertCandidate: (v) => {
        const object = v.object as Record<string, unknown> & { params: Record<string, unknown> };
        const id = `00000000-0000-4000-8000-0000000001${String(inserted.length).padStart(2, "0")}`;
        const guide = all.find((r) => r.id === object.params.guide_image_id);
        const source = all.find((r) => r.id === object.params.align_source_image_id);
        const target = object.params.target_position as number;
        const created = row({
          ...object,
          id,
          review_status: "pending",
          drawing_id: source?.drawing_id ?? id,
          start_drawing_id: target === 0 ? null : (source?.start_drawing_id ?? guide?.drawing_id ?? null),
        });
        inserted.push(object);
        all.push(created);
        return { insert_images_exercise_images_one: created };
      },
    },
  });
  return { ...fake, inserted };
}

const uploads = (seen: Seen[]) => seen.filter((s): s is Extract<Seen, { kind: "upload" }> => s.kind === "upload");

test("images_save_candidates: refuses without the product owner's validation, before any request", async () => {
  const work = tempDir();
  const { backend, seen } = backendForSave();
  const path = draft(work, "end.png", {});
  for (const flag of [false, undefined as unknown as boolean]) {
    await assert.rejects(
      saveCandidates(backend, { validated_by_product_owner: flag, exo_id: 18, subject: "man", frames: [{ path }] }),
      { message: NOT_VALIDATED_MESSAGE },
    );
  }
  assert.equal(seen.length, 0);
});

test("images_save_candidates: new Start + End: PNG uploads, pending inactive rows, the End goes with the new Start", async () => {
  const work = tempDir();
  const { backend, seen, inserted } = backendForSave();
  const end = draft(work, "end.png", {});
  const start = draft(work, "start.png", { position: 0, prompt: "start prompt" });
  const result = await saveCandidates(backend, {
    validated_by_product_owner: true,
    exo_id: 18,
    subject: "man",
    frames: [{ path: end }, { path: start }],
  });

  const up = uploads(seen);
  assert.equal(up.length, 2);
  assert.equal(up[0].url, "https://sub.storage.r.nhost.run/v1/files");
  assert.equal(up[0].bucket, "exercise-images");
  assert.equal(up[0].type, "image/png");
  assert.match(up[0].name, /^styles\/twinfit\/frames\/exo_18\/man_p0_\d+\.png$/, "the Start first");
  assert.match(up[1].name, /^styles\/twinfit\/frames\/exo_18\/man_p2_\d+\.png$/);
  assert.ok(up[0].bytes.equals(readFileSync(start)), "the validated PNG as is");

  const [startRow, endRow] = inserted as (Record<string, unknown> & { params: Record<string, unknown> })[];
  assert.deepEqual(
    { ...startRow, params: undefined },
    {
      style_id: "style-t",
      exo_id: 18,
      subject: "man",
      file_id: "file-new-1",
      image_url: "https://sub.storage.r.nhost.run/v1/files/file-new-1",
      model: "gpt-image-2.5-sunburst-2026-09-08",
      prompt: "start prompt",
      params: undefined,
      usage: { total_tokens: 5 },
      created_by: "user-1",
      position: null,
      active: false,
    },
  );
  assert.equal(startRow.params.target_position, 0);
  assert.equal(startRow.params.guide_image_id, null);
  assert.equal(startRow.params.created_with, "twinfit-support-plugin");
  assert.equal(startRow.params.quality, "low");
  assert.deepEqual(startRow.params.input_image_ids, [ID.start]);
  assert.deepEqual(startRow.params.input_file_ids, ["file-start", ID.ref]);
  assert.equal(endRow.params.target_position, 2);
  assert.equal(endRow.params.guide_image_id, "00000000-0000-4000-8000-000000000100", "guide = the new Start's id");
  assert.equal("start_drawing_id" in endRow, false, "role staff cannot insert start_drawing_id: the trigger derives it");

  const summary = JSON.parse((result.content[0] as { text: string }).text);
  assert.equal(summary.saved[1].start_drawing_id, "00000000-0000-4000-8000-000000000100");
  assert.equal(summary.saved[1].start_from, "the Start saved in this call");
  assert.equal(summary.saved[1].warning, undefined);
  assert.equal(summary.saved[0].review_status, "pending");
  assert.equal(summary.saved[0].active, false);
});

test("images_save_candidates: an End drafted from the live Start goes with it; without a Start it is refused before upload", async () => {
  const work = tempDir();
  const { backend, seen, inserted } = backendForSave();
  const end = draft(work, "end.png", {});
  const result = await saveCandidates(backend, { validated_by_product_owner: true, exo_id: 18, subject: "man", frames: [{ path: end }] });
  assert.equal((inserted[0] as { params: Record<string, unknown> }).params.guide_image_id, ID.start);
  assert.equal(JSON.parse((result.content[0] as { text: string }).text).saved[0].start_drawing_id, ID.start);

  const lost = draft(work, "end-lost.png", { inputs: [{ id: ID.ref, kind: "file", file_id: ID.ref }] });
  const before = uploads(seen).length;
  await assert.rejects(
    saveCandidates(backend, { validated_by_product_owner: true, exo_id: 18, subject: "man", frames: [{ path: lost }] }),
    /cannot tell which Start it goes with. Pass start_image_id/,
  );
  assert.equal(uploads(seen).length, before);

  await saveCandidates(backend, {
    validated_by_product_owner: true,
    exo_id: 18,
    subject: "man",
    frames: [{ path: lost, start_image_id: ID.start }],
  });
  assert.equal((inserted[1] as { params: Record<string, unknown> }).params.guide_image_id, ID.start);
});

test("images_save_candidates: a fixed copy of a stored frame is saved like Support's frame-align", async () => {
  const work = tempDir();
  const { backend, inserted } = backendForSave();
  const path = writeFrame(join(work, "18", "man", "stored-end-fixed.png"), pngOf(figure()), {
    kind: "fix",
    exo_id: 18,
    subject: "man",
    position: 2,
    created_at: "2026-11-28T10:00:00Z",
    style_code: null,
    model: "gpt-image-2.5-sunburst-2026-09-08",
    prompt: "end prompt",
    params: { quality: "low", target_position: 2 },
    usage: null,
    inputs: [],
    image_id: ID.end,
    file_id: "file-end",
    fixes: [{ translate: { dx: -4, dy: 2 } }],
  });
  const result = await saveCandidates(backend, { validated_by_product_owner: true, exo_id: 18, subject: "man", frames: [{ path }] });
  const object = inserted[0] as { model: string; prompt: string; usage: unknown; params: Record<string, unknown> };
  assert.equal(object.model, "frame-align");
  assert.equal(object.prompt, "end prompt");
  assert.equal(object.usage, null);
  assert.equal(object.params.frame_align, true);
  assert.equal(object.params.align_source_image_id, ID.end);
  assert.deepEqual([object.params.align_dx, object.params.align_dy], [-4, 2]);
  assert.equal("guide_image_id" in object.params, false);
  assert.equal(JSON.parse((result.content[0] as { text: string }).text).saved[0].start_drawing_id, ID.start);
});

test("images_save_candidates: refuses a Mid for a two-frame exercise and files of another exercise", async () => {
  const work = tempDir();
  const { backend } = backendForSave(true);
  const mid = draft(work, "mid.png", { position: 1 });
  await assert.rejects(
    saveCandidates(backend, { validated_by_product_owner: true, exo_id: 18, subject: "man", frames: [{ path: mid }] }),
    /uses two frames/,
  );
  await assert.rejects(
    saveCandidates(backend, { validated_by_product_owner: true, exo_id: 19, subject: "man", frames: [{ path: mid }] }),
    /made for exercise #18 man, not #19 man/,
  );
});
