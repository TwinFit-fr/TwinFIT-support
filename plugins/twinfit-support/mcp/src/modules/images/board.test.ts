import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardImageRow } from "../../graphql/operations.ts";
import {
  boardStatus,
  buildBoard,
  englishDescription,
  framePositionsFor,
  resolveTwoFrames,
  sequenceState,
  subjectStatus,
  toBoardItem,
} from "./board.ts";
import { matchesFilters } from "./frames.ts";

const frame = (patch: Partial<BoardImageRow>): BoardImageRow => ({
  exo_id: 1,
  subject: "man",
  position: null,
  active: false,
  review_status: "pending",
  drawing_id: "d",
  start_drawing_id: null,
  ...patch,
});

/** An approved, published sequence for one subject (Mid / End drawn on the Start). */
const published = (subject: "man" | "woman", positions: number[], exo_id = 1): BoardImageRow[] =>
  positions.map((position) =>
    frame({
      exo_id,
      subject,
      position,
      active: true,
      review_status: "approved",
      drawing_id: `${subject}-${position}`,
      start_drawing_id: position === 0 ? null : `${subject}-0`,
    }),
  );

test("two frames: the stored option wins; otherwise empty exercises use two and others keep three", () => {
  assert.equal(resolveTwoFrames(true, true), true);
  assert.equal(resolveTwoFrames(false, false), false);
  assert.equal(resolveTwoFrames(null, false), true);
  assert.equal(resolveTwoFrames(undefined, true), false);
  assert.deepEqual(framePositionsFor(true), [0, 2]);
  assert.deepEqual(framePositionsFor(false), [0, 1, 2]);
});

test("sequenceState: empty without active frames, published when approved and drawn on the Start", () => {
  assert.equal(sequenceState([frame({})], true), "empty");
  assert.equal(sequenceState(published("man", [0, 2]), true), "published");
  assert.equal(sequenceState(published("man", [0, 2]), false), "unpublished"); // Mid missing
  assert.equal(sequenceState(published("man", [0, 1, 2]), false), "published");

  const pendingEnd = published("man", [0, 2]).map((f) => (f.position === 2 ? { ...f, review_status: "pending" as const } : f));
  assert.equal(sequenceState(pendingEnd, true), "unpublished");
  const otherStart = published("man", [0, 2]).map((f) => (f.position === 2 ? { ...f, start_drawing_id: "old" } : f));
  assert.equal(sequenceState(otherStart, true), "unpublished");
  const pendingStart = published("man", [0, 2]).map((f) => (f.position === 0 ? { ...f, review_status: "pending" as const } : f));
  assert.equal(sequenceState(pendingStart, true), "unpublished");
});

test("subjectStatus: complete, partial, inactive_only, empty (only the exercise's positions count)", () => {
  assert.equal(subjectStatus(published("man", [0, 2]), "man", true).status, "complete");
  assert.equal(subjectStatus(published("man", [0]), "man", true).status, "partial");
  // An active Mid does not count for a two-frame exercise.
  assert.equal(subjectStatus(published("man", [1]), "man", true).status, "inactive_only");
  assert.equal(subjectStatus([frame({})], "man", true).status, "inactive_only");
  assert.deepEqual(subjectStatus(published("man", [0, 2]), "woman", true), {
    subject: "woman",
    status: "empty",
    sequence: "empty",
  });
});

test("boardStatus from the subjects", () => {
  const s = (status: "complete" | "partial" | "inactive_only" | "empty") => ({ subject: "man" as const, status, sequence: "empty" as const });
  assert.equal(boardStatus([s("complete"), s("complete")], 4), "complete");
  assert.equal(boardStatus([s("complete"), s("empty")], 2), "partial");
  assert.equal(boardStatus([s("inactive_only"), s("partial")], 3), "partial");
  assert.equal(boardStatus([s("inactive_only"), s("empty")], 1), "inactive_only");
  assert.equal(boardStatus([s("empty"), s("empty")], 0), "empty");
});

test("buildBoard: catalog order, options per exercise, review counts and per-subject state", () => {
  const board = buildBoard({
    images_exercise_options: [{ exo_id: 2, two_frames: false }],
    catalog_exercises: [
      { exo_id: 1, display_name: "Squat", active: true },
      { exo_id: 2, display_name: "Reverse Lunge", active: true },
      { exo_id: 3, display_name: "Plank", active: false },
    ],
    images_exercise_images: [
      ...published("man", [0, 2], 1),
      ...published("woman", [0, 2], 1),
      ...published("man", [0, 1, 2], 2),
      frame({ exo_id: 2, subject: "woman", review_status: "rejected" }),
      frame({ exo_id: 2, subject: "woman" }),
    ],
  });
  assert.deepEqual(board.map((b) => b.exo_id), [1, 2, 3]);

  const squat = board[0];
  // No stored option and images present: three frames, so Start + End alone are not complete.
  assert.equal(squat.two_frames, false);
  assert.equal(squat.status, "partial");
  assert.deepEqual(squat.by_subject.map((s) => s.sequence), ["unpublished", "unpublished"]);

  const lunge = board[1];
  assert.deepEqual(lunge.review_counts, { pending: 1, approved: 3, rejected: 1 });
  assert.deepEqual(lunge.by_subject, [
    { subject: "man", status: "complete", sequence: "published" },
    { subject: "woman", status: "inactive_only", sequence: "empty" },
  ]);
  assert.equal(matchesFilters(lunge, { missingSubject: "woman" }), true);
  assert.equal(matchesFilters(lunge, { review: "rejected" }), true);
  assert.equal(matchesFilters(squat, { review: "unpublished" }), true);
  assert.equal(matchesFilters(lunge, { review: "unpublished" }), false);
  assert.equal(matchesFilters(lunge, { status: "partial" }), true);

  const plank = board[2];
  assert.equal(plank.two_frames, true);
  assert.deepEqual(plank.frame_positions, [0, 2]);
  assert.equal(plank.active, false);
});

test("toBoardItem keeps the description; englishDescription prefers en", () => {
  const item = toBoardItem({ exo_id: 9, display_name: "Curl", active: true }, published("man", [0, 2], 9), true, "Bend the elbows.");
  assert.equal(item.description, "Bend the elbows.");
  assert.equal(item.by_subject[0].sequence, "published");
  assert.equal(
    englishDescription([
      { locale: "fr", description: "Fléchir" },
      { locale: "en", description: " Bend " },
    ]),
    "Bend",
  );
  assert.equal(englishDescription([{ locale: "en", description: null }, { locale: "es", description: "Doblar" }]), "Doblar");
  assert.equal(englishDescription([]), "");
});
