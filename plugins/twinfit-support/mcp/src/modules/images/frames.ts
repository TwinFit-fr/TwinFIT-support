import type { ExerciseImage, ExerciseImageBoardItem, ReviewStatus, Subject } from "./types.ts";

export const POSITION_LABEL: Record<number, string> = { 0: "Start", 1: "Mid", 2: "End" };

/**
 * How the app plays a sequence (TwinFIT-UI ExerciseFrame.kt): 3 frames loop Start, Mid, End, Mid
 * holding 600 / 300 / 600 / 300 ms; 2 frames alternate Start and End, 900 ms each.
 */
export function playback(framePositions: number[]): { order: number[]; holdMs: number[] } {
  const set = new Set(framePositions);
  if ([0, 1, 2].every((p) => set.has(p))) return { order: [0, 1, 2, 1], holdMs: [600, 300, 600, 300] };
  const order = [...set].sort((a, b) => a - b);
  return { order, holdMs: order.map(() => Math.round(1800 / Math.max(order.length, 1))) };
}

export type ListFilters = {
  review?: ReviewStatus | "unpublished";
  status?: ExerciseImageBoardItem["status"];
  missingSubject?: Subject;
  query?: string;
};

/** The board filters of Support (lib/images/board-filters.ts) plus "a subject is not in the app". */
export function matchesFilters(ex: ExerciseImageBoardItem, f: ListFilters): boolean {
  if (f.status && ex.status !== f.status) return false;
  if (f.review === "unpublished") {
    if (!ex.by_subject.some((s) => s.sequence === "unpublished")) return false;
  } else if (f.review && !(ex.review_counts[f.review] > 0)) {
    return false;
  }
  if (f.missingSubject) {
    const subject = ex.by_subject.find((s) => s.subject === f.missingSubject);
    if (subject?.sequence === "published") return false;
  }
  const q = f.query?.trim().toLowerCase();
  if (q && !ex.display_name.toLowerCase().includes(q) && String(ex.exo_id) !== q.replace(/^#/, "")) {
    return false;
  }
  return true;
}

/** One line per exercise for a listing. */
export function summarize(ex: ExerciseImageBoardItem) {
  return {
    exo_id: ex.exo_id,
    name: ex.display_name,
    frames: ex.two_frames ? "Start + End" : "Start + Mid + End",
    status: ex.status,
    in_app: Object.fromEntries(ex.by_subject.map((s) => [s.subject, s.sequence])),
    review_counts: ex.review_counts,
  };
}

/** The frame an image is for: its position when active, else the position it was made for. */
export function intendedPosition(image: ExerciseImage): number | null {
  return image.position ?? image.params?.target_position ?? null;
}

/** Live frames and candidates of one subject, newest candidates first. */
export function subjectImages(images: ExerciseImage[], subject: Subject) {
  const mine = images.filter((img) => img.subject === subject);
  const live = mine
    .filter((img) => img.active && img.position != null)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const candidates = mine
    .filter((img) => !img.active && img.review_status !== "rejected")
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { live, candidates };
}

export function describeImage(image: ExerciseImage) {
  const position = intendedPosition(image);
  return {
    id: image.id,
    frame: position == null ? "unknown" : POSITION_LABEL[position],
    active: image.active,
    review_status: image.review_status,
    drawn_on_start: image.start_drawing_id,
    drawing_id: image.drawing_id,
    created_at: image.created_at,
    image_url: image.image_url,
  };
}

/** Nhost Storage resize, as the app and Support do for thumbnails. */
export function thumbUrl(imageUrl: string, width: number, quality = 80): string {
  const separator = imageUrl.includes("?") ? "&" : "?";
  return `${imageUrl}${separator}w=${width}&q=${quality}`;
}
