import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { floorShadow, removeFloorShadow, staticShift, translate, transparency } from "./analysis.ts";
import { checkFrames } from "./check.ts";
import { decodePng } from "./png.ts";
import { ID, fakeBackend, figure, frame, pngOf, row, tempDir } from "./testing.ts";
import { writeFrame, type FrameMeta } from "./workdir.ts";

const shadowed = () =>
  frame(200, 200, [
    { x: 40, y: 170, w: 120, h: 14 },
    { x: 80, y: 60, w: 40, h: 110 },
    { x: 20, y: 187, w: 60, h: 9, alpha: 80, rgb: [90, 90, 90] }, // grey patch on the floor, apart from the drawing
  ]);

test("staticShift: finds how far the static band moved against the Start, and its correction", () => {
  const report = staticShift(figure(), figure(6, -3, true), { band: "bottom", size: 0.25 });
  assert.equal(report.dx, 6);
  assert.equal(report.dy, -3);
  assert.deepEqual(report.correction, { dx: -6, dy: 3 });
  assert.equal(report.aligned, false);
  assert.ok(report.mismatch_before > 0.2);
  assert.ok(report.mismatch_after < 0.05, "only the free body edge at the band border disagrees");

  const still = staticShift(figure(), figure(0, 0, true), { band: "bottom", size: 0.25 });
  assert.deepEqual([still.dx, still.dy, still.aligned], [0, 0, true]);

  // a box around the platform only
  const box = staticShift(figure(), figure(-20, 10), { box: { x: 0.1, y: 0.7, width: 0.8, height: 0.3 } }, 30);
  assert.deepEqual([box.dx, box.dy], [-20, 10]);

  const fixed = translate(figure(6, -3, true), report.correction.dx, report.correction.dy);
  assert.equal(staticShift(figure(), fixed, { band: "bottom", size: 0.25 }).aligned, true);
});

test("floorShadow: semi-transparent floor pixels apart from the drawing; soft edges are not a shadow", () => {
  const shadow = floorShadow(shadowed());
  assert.equal(shadow.detected, true);
  assert.equal(shadow.pixels, 60 * 9);
  assert.deepEqual(shadow.box, { x: 20, y: 187, width: 60, height: 9 });
  assert.equal(shadow.mean_alpha, 80);

  // an anti-aliased edge right against the feet
  const soft = frame(200, 200, [
    { x: 80, y: 60, w: 40, h: 120 },
    { x: 78, y: 60, w: 2, h: 120, alpha: 120 },
  ]);
  assert.equal(floorShadow(soft).detected, false);
  assert.equal(floorShadow(figure()).detected, false);

  const { image, cleared } = removeFloorShadow(shadowed());
  assert.equal(cleared, 540);
  assert.equal(floorShadow(image).pixels, 0);
  assert.equal(image.data[(170 * 200 + 50) * 4 + 3], 255, "the platform is kept");
});

test("transparency: corners of a transparent frame are clear; an opaque background is reported", () => {
  const clear = transparency(figure());
  assert.equal(clear.background_transparent, true);
  assert.deepEqual(clear.corners_alpha, [0, 0, 0, 0]);
  assert.equal(clear.border_non_transparent, 0);

  const opaque = transparency(frame(100, 100, [{ x: 0, y: 0, w: 100, h: 100, rgb: [242, 228, 206] }]));
  assert.equal(opaque.background_transparent, false);
  assert.deepEqual(opaque.corners_alpha, [255, 255, 255, 255]);
  assert.equal(opaque.transparent_share, 0);
});

test("images_check_frames: local drafts and a stored frame; fixes go to new files, inputs untouched", async () => {
  const work = tempDir();
  const meta: FrameMeta = {
    kind: "draft",
    exo_id: 18,
    subject: "man",
    position: 2,
    created_at: "2026-11-28T10:00:00Z",
    style_code: "TWINFIT",
    model: "m",
    prompt: "p",
    params: { quality: "low" },
    usage: null,
    inputs: [],
  };
  const endPath = writeFrame(join(work, "18", "man", "end-v1.png"), pngOf(shadowedShifted()), meta);
  const before = readFileSync(endPath);
  const { backend, seen } = fakeBackend({
    graphql: {
      PluginImagesGetImages: () => ({
        images_exercise_images: [row({ id: ID.start, file_id: "file-start", position: 0, active: true, drawing_id: ID.start })],
      }),
    },
    file: () => new Response(new Uint8Array(pngOf(figure())), { headers: { "content-type": "image/png" } }),
  });

  const result = await checkFrames(() => backend, work, {
    frames: [{ image_id: ID.start }, { path: endPath }],
    static_band: "bottom",
    band_size: 0.25,
    fixes: [{ frame: 1, translate: { dx: -6, dy: 3 }, remove_shadow: true }],
    preview_width: 64,
  });
  const summary = JSON.parse((result.content[0] as { text: string }).text);

  assert.equal(seen.find((s) => s.kind === "file")?.url, "https://sub.storage.r.nhost.run/v1/files/file-start?f=png");
  assert.equal(summary.frames[0].path, join(work, "18", "man", `stored-start-${ID.start}.png`));
  assert.equal(summary.frames[0].static_shift, undefined);
  assert.deepEqual([summary.frames[1].static_shift.dx, summary.frames[1].static_shift.dy], [6, -3]);
  assert.equal(summary.frames[1].floor_shadow.detected, true);

  const [fix] = summary.fixes;
  assert.equal(fix.path, join(work, "18", "man", "end-v1-fixed.png"));
  assert.equal(fix.saveable, true);
  assert.ok(readFileSync(endPath).equals(before), "the input is not overwritten");
  const fixed = decodePng(readFileSync(fix.path));
  assert.equal(floorShadow(fixed).pixels, 0);
  assert.equal(staticShift(figure(), fixed, { band: "bottom", size: 0.25 }).aligned, true);
  const fixedMeta = JSON.parse(readFileSync(fix.path.replace(/\.png$/, ".json"), "utf8"));
  assert.equal(fixedMeta.kind, "fix");
  assert.equal(fixedMeta.fixed_from, endPath);
  assert.deepEqual(fixedMeta.fixes, [{ remove_shadow: { cleared_pixels: 60 * 9 } }, { translate: { dx: -6, dy: 3 } }]);
  assert.equal(result.content.length, 3);

  // again: the stored frame is reused, the fix gets a new name
  const again = await checkFrames(() => backend, work, {
    frames: [{ image_id: ID.start }, { path: endPath }],
    fixes: [{ frame: 1, remove_shadow: true }],
  });
  assert.equal(seen.filter((s) => s.kind === "file").length, 1);
  assert.equal(JSON.parse((again.content[0] as { text: string }).text).fixes[0].path, join(work, "18", "man", "end-v1-fixed-2.png"));
});

test("images_check_frames: a file that is not a PNG is refused", async () => {
  const work = tempDir();
  const path = join(work, "x.webp");
  writeFileSync(path, Buffer.from("RIFF0000WEBP"));
  await assert.rejects(checkFrames(() => { throw new Error("no backend"); }, work, { frames: [{ path }] }), /is not a PNG file/);
});

/** The figure with its platform and feet moved by (6, -3) and a floor shadow. */
function shadowedShifted() {
  const image = figure(6, -3, true);
  for (let y = 190; y < 199; y++) {
    for (let x = 20; x < 80; x++) {
      const i = (y * 200 + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = 90;
      image.data[i + 3] = 80;
    }
  }
  return image;
}
