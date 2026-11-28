// The Images board's derived state, as Support computes it: src/lib/images/queries.ts
// (subjectStatus, boardStatus, toBoardItem, englishDescription), src/lib/images/publication.ts
// (sequenceState, reviewCounts) and src/lib/images/types.ts (framePositionsFor, resolveTwoFrames).
// Keep these in step with Support.
import type { BoardImageRow } from "../../graphql/operations.ts";
import type {
  BoardStatus,
  ExerciseImageBoardItem,
  ReviewStatus,
  SequenceState,
  Subject,
  SubjectFrameStatus,
} from "./types.ts";

export const SUBJECTS: readonly Subject[] = ["man", "woman"];
const REVIEW_STATUSES: readonly ReviewStatus[] = ["pending", "approved", "rejected"];

/** Positions a sequence uses: Start and End, plus Mid unless the exercise uses two frames. */
export function framePositionsFor(twoFrames: boolean): number[] {
  return twoFrames ? [0, 2] : [0, 1, 2];
}

/**
 * The stored `exercise_options.two_frames` wins. Otherwise an exercise without images defaults to
 * two frames (Start + End), and one that already has images keeps three (legacy).
 */
export function resolveTwoFrames(stored: boolean | null | undefined, hasImages: boolean): boolean {
  if (stored != null) return stored;
  return !hasImages;
}

/** The active frame of each position (at most one per position, as the database guarantees). */
function activeByPosition<T extends Pick<BoardImageRow, "active" | "position">>(images: T[]): Map<number, T> {
  const map = new Map<number, T>();
  for (const image of images) {
    if (image.active && image.position != null) map.set(image.position, image);
  }
  return map;
}

/**
 * Mirrors `images.published_frames` for the frames of ONE (style, exercise, subject): every frame
 * the exercise uses is active and approved, and each Mid / End was drawn on the active Start.
 */
export function isSequencePublished(images: BoardImageRow[], twoFrames: boolean): boolean {
  const active = activeByPosition(images);
  const start = active.get(0);
  if (!start || start.review_status !== "approved") return false;
  return framePositionsFor(twoFrames).every((position) => {
    const frame = active.get(position);
    if (!frame || frame.review_status !== "approved") return false;
    return position === 0 || frame.start_drawing_id === start.drawing_id;
  });
}

/** Published, or active frames the app does not show, or nothing active. */
export function sequenceState(images: BoardImageRow[], twoFrames: boolean): SequenceState {
  if (!images.some((image) => image.active && image.position != null)) return "empty";
  return isSequencePublished(images, twoFrames) ? "published" : "unpublished";
}

/** Frames per review status. */
export function reviewCounts(images: Pick<BoardImageRow, "review_status">[]): Record<ReviewStatus, number> {
  const counts = Object.fromEntries(REVIEW_STATUSES.map((status) => [status, 0])) as Record<ReviewStatus, number>;
  for (const image of images) counts[image.review_status] += 1;
  return counts;
}

/** One subject's board status: every frame active, some, only inactive ones, or none. */
export function subjectStatus(
  images: BoardImageRow[],
  subject: Subject,
  twoFrames: boolean,
): SubjectFrameStatus {
  const framePositions = framePositionsFor(twoFrames);
  const mine = images.filter((img) => img.subject === subject);
  const active = mine.filter((img) => img.active && img.position != null && framePositions.includes(img.position));
  const activePositions = new Set(active.map((img) => img.position));
  let status: BoardStatus = "empty";
  if (framePositions.every((p) => activePositions.has(p))) status = "complete";
  else if (active.length > 0) status = "partial";
  else if (mine.length > 0) status = "inactive_only";
  return { subject, status, sequence: sequenceState(mine, twoFrames) };
}

/** The exercise's board status from its subjects. */
export function boardStatus(bySubject: SubjectFrameStatus[], imageCount: number): BoardStatus {
  if (bySubject.every((s) => s.status === "complete")) return "complete";
  if (bySubject.some((s) => s.status === "complete" || s.status === "partial")) return "partial";
  if (imageCount > 0) return "inactive_only";
  return "empty";
}

/** The English description, else the first localized one. */
export function englishDescription(localizations: { locale: string; description: string | null }[]): string {
  const en = localizations.find((item) => item.locale === "en");
  return en?.description?.trim() || localizations.find((item) => item.description)?.description || "";
}

/** One exercise of the board, from its catalog row, its frames in the style and its stored option. */
export function toBoardItem(
  exercise: { exo_id: number; display_name: string; active: boolean },
  images: BoardImageRow[],
  storedTwoFrames: boolean | null | undefined,
  description: string | null = null,
): ExerciseImageBoardItem {
  const twoFrames = resolveTwoFrames(storedTwoFrames, images.length > 0);
  const bySubject = SUBJECTS.map((subject) => subjectStatus(images, subject, twoFrames));
  return {
    exo_id: exercise.exo_id,
    display_name: exercise.display_name,
    active: exercise.active,
    two_frames: twoFrames,
    frame_positions: framePositionsFor(twoFrames),
    status: boardStatus(bySubject, images.length),
    review_counts: reviewCounts(images),
    by_subject: bySubject,
    description,
  };
}

/** The whole board (catalog order), from the rows of `PluginImagesListExercises`. */
export function buildBoard(data: {
  images_exercise_options: { exo_id: number; two_frames: boolean }[];
  catalog_exercises: { exo_id: number; display_name: string; active: boolean }[];
  images_exercise_images: BoardImageRow[];
}): ExerciseImageBoardItem[] {
  const byExo = new Map<number, BoardImageRow[]>();
  for (const img of data.images_exercise_images) {
    const list = byExo.get(img.exo_id) ?? [];
    list.push(img);
    byExo.set(img.exo_id, list);
  }
  const options = new Map(data.images_exercise_options.map((o) => [o.exo_id, o.two_frames] as const));
  return data.catalog_exercises.map((ex) => toBoardItem(ex, byExo.get(ex.exo_id) ?? [], options.get(ex.exo_id)));
}
