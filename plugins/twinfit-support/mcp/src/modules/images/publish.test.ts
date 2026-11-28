import assert from "node:assert/strict";
import { test } from "node:test";
import { LIVE_CHANGED_MESSAGE, publishErrorMessage, publishSequence } from "./publish.ts";
import { ID, fakeBackend, row } from "./testing.ts";

const START = row({ id: ID.newStart, position: null, params: { target_position: 0 }, drawing_id: ID.newStart });
const LIVE = [
  row({ id: ID.start, position: 0, active: true, review_status: "approved" }),
  row({ id: ID.end, position: 2, active: true, review_status: "approved", start_drawing_id: ID.start }),
];

function backendForPublish(live = LIVE, publish?: () => unknown) {
  return fakeBackend({
    graphql: {
      PluginImagesGetImages: () => ({ images_exercise_images: [START] }),
      PluginImagesLiveFrames: () => ({ images_exercise_images: live }),
      PluginImagesPublishSequence:
        publish ??
        (() => ({
          images_publish_exercise_sequence: [
            row({ id: ID.newStart, position: 0, active: true, review_status: "approved" }),
            row({ id: ID.newEnd, position: 2, active: true, review_status: "approved", start_drawing_id: ID.newStart }),
          ],
        })),
    },
  });
}

test("images_publish_sequence: checks the live frames, then calls the mutation with the frames", async () => {
  const { backend, seen } = backendForPublish();
  const result = await publishSequence(backend, {
    start_id: ID.newStart,
    end_id: ID.newEnd,
    expected_live: { start: ID.start, mid: null, end: ID.end },
  });
  assert.deepEqual(
    seen.map((s) => (s.kind === "graphql" ? [s.op, s.variables] : s.kind)),
    [
      ["PluginImagesGetImages", { ids: [ID.newStart] }],
      ["PluginImagesLiveFrames", { styleId: "style-t", exoId: 18, subject: "man" }],
      ["PluginImagesPublishSequence", { startId: ID.newStart, endId: ID.newEnd, midId: null }],
    ],
  );
  const summary = JSON.parse((result.content[0] as { text: string }).text);
  assert.deepEqual(summary.published.map((p: { frame: string }) => p.frame), ["start", "end"]);
  assert.deepEqual(summary.replaced, { start: ID.start, mid: null, end: ID.end });
});

test("images_publish_sequence: refused when the live frames changed since the caller looked", async () => {
  const { backend, seen } = backendForPublish([LIVE[0]]);
  await assert.rejects(
    publishSequence(backend, { start_id: ID.newStart, end_id: ID.newEnd, expected_live: { start: ID.start, mid: null, end: ID.end } }),
    (error: Error) => error.message.startsWith(LIVE_CHANGED_MESSAGE) && error.message.includes(`"end":null`),
  );
  assert.equal(seen.some((s) => s.kind === "graphql" && s.op === "PluginImagesPublishSequence"), false);
});

test("images_publish_sequence: the backend's refusals in words", async () => {
  const { backend } = backendForPublish(LIVE, () => {
    throw new Error(`frame_drawn_on_another_start: ${ID.newEnd}`);
  });
  await assert.rejects(
    publishSequence(backend, { start_id: ID.newStart, end_id: ID.newEnd, mid_id: ID.mid, expected_live: { start: ID.start, mid: null, end: ID.end } }),
    /Not published: The End was drawn on a different Start/,
  );
  assert.match(publishErrorMessage("PluginImagesPublishSequence: mid_image_required", () => null), /three frames: a Mid is required/);
  assert.match(publishErrorMessage(`frame_rejected: ${ID.start}`, (id) => (id === ID.start ? "The Start" : null)), /^The Start was rejected/);
  assert.equal(publishErrorMessage("something else", () => null), "something else");
});
