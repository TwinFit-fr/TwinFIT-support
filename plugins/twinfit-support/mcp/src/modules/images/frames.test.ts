import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesFilters, playback, subjectImages, thumbUrl } from "./frames.ts";
import type { ExerciseImage, ExerciseImageBoardItem } from "./types.ts";

test("playback follows the app: 3 frames loop Start Mid End Mid, 2 frames alternate", () => {
  assert.deepEqual(playback([0, 1, 2]), { order: [0, 1, 2, 1], holdMs: [600, 300, 600, 300] });
  assert.deepEqual(playback([0, 2]), { order: [0, 2], holdMs: [900, 900] });
});

const board = (patch: Partial<ExerciseImageBoardItem>): ExerciseImageBoardItem => ({
  exo_id: 18,
  display_name: "Reverse Lunge",
  active: true,
  two_frames: false,
  frame_positions: [0, 1, 2],
  status: "complete",
  review_counts: { pending: 0, approved: 6, rejected: 0 },
  by_subject: [
    { subject: "man", status: "complete", sequence: "published", active_frames: [] },
    { subject: "woman", status: "complete", sequence: "published", active_frames: [] },
  ],
  description: null,
  ...patch,
});

test("matchesFilters: review, missing subject and query", () => {
  assert.equal(matchesFilters(board({}), { review: "pending" }), false);
  assert.equal(matchesFilters(board({ review_counts: { pending: 2, approved: 0, rejected: 0 } }), { review: "pending" }), true);
  const womanMissing = board({
    by_subject: [
      { subject: "man", status: "complete", sequence: "published", active_frames: [] },
      { subject: "woman", status: "inactive_only", sequence: "empty", active_frames: [] },
    ],
  });
  assert.equal(matchesFilters(womanMissing, { missingSubject: "woman" }), true);
  assert.equal(matchesFilters(womanMissing, { missingSubject: "man" }), false);
  assert.equal(matchesFilters(board({}), { query: "#18" }), true);
  assert.equal(matchesFilters(board({}), { query: "lunge" }), true);
  assert.equal(matchesFilters(board({}), { query: "squat" }), false);
});

const image = (patch: Partial<ExerciseImage>): ExerciseImage => ({
  id: "i",
  exo_id: 18,
  subject: "man",
  image_url: "https://x/files/f",
  position: null,
  active: false,
  review_status: "pending",
  drawing_id: "i",
  start_drawing_id: null,
  created_at: "2026-11-28T10:00:00Z",
  params: null,
  ...patch,
});

test("subjectImages splits live frames by position and candidates newest first, without rejected", () => {
  const images = [
    image({ id: "end", active: true, position: 2 }),
    image({ id: "start", active: true, position: 0 }),
    image({ id: "old", created_at: "2026-11-01T00:00:00Z" }),
    image({ id: "new", created_at: "2026-11-20T00:00:00Z" }),
    image({ id: "no", review_status: "rejected" }),
    image({ id: "her", subject: "woman" }),
  ];
  const { live, candidates } = subjectImages(images, "man");
  assert.deepEqual(live.map((i) => i.id), ["start", "end"]);
  assert.deepEqual(candidates.map((i) => i.id), ["new", "old"]);
});

test("thumbUrl adds the Storage resize parameters", () => {
  assert.equal(thumbUrl("https://x/files/f", 384), "https://x/files/f?w=384&q=80");
  assert.equal(thumbUrl("https://x/files/f?a=1", 128, 70), "https://x/files/f?a=1&w=128&q=70");
});
