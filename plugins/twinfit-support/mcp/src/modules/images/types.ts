// The parts of Support's image API responses this module reads (src/lib/images/types.ts in the
// Support app is the source; keep these in step with it).

export type Subject = "man" | "woman";
export type ReviewStatus = "pending" | "approved" | "rejected";
export type SequenceState = "published" | "unpublished" | "empty";
export type BoardStatus = "complete" | "partial" | "inactive_only" | "empty";

export type ImageStyle = {
  id: string;
  code: string;
  name: string;
  published: boolean;
  is_default: boolean;
};

export type ExerciseImage = {
  id: string;
  exo_id: number;
  subject: Subject;
  image_url: string;
  position: number | null;
  active: boolean;
  review_status: ReviewStatus;
  drawing_id: string;
  start_drawing_id: string | null;
  created_at: string;
  params: { target_position?: number | null } | null;
};

export type SubjectFrameStatus = {
  subject: Subject;
  status: BoardStatus;
  sequence: SequenceState;
  active_frames: { position: number; image_url: string }[];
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
