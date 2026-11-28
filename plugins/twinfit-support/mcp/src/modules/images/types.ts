// What the images tools work with, built from the backend rows (src/graphql/operations.ts). The
// shapes follow Support's src/lib/images/types.ts, limited to what the tools use.
import type { ExerciseImageRow, StyleRow } from "../../graphql/operations.ts";

export type Subject = "man" | "woman";
export type ReviewStatus = "pending" | "approved" | "rejected";
export type SequenceState = "published" | "unpublished" | "empty";
export type BoardStatus = "complete" | "partial" | "inactive_only" | "empty";

export type ImageStyle = StyleRow;

export type ExerciseImage = ExerciseImageRow;

export type SubjectFrameStatus = {
  subject: Subject;
  status: BoardStatus;
  sequence: SequenceState;
};

export type ExerciseImageBoardItem = {
  exo_id: number;
  display_name: string;
  active: boolean;
  two_frames: boolean;
  frame_positions: number[];
  status: BoardStatus;
  review_counts: Record<ReviewStatus, number>;
  by_subject: SubjectFrameStatus[];
  description: string | null;
};

export type ExerciseImageDetail = ExerciseImageBoardItem & {
  images: ExerciseImage[];
};
