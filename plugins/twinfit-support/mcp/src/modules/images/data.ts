// Reads shared by the images tools.
import type { BackendClient } from "../../core/backend.ts";
import {
  PluginImagesGetExercise,
  PluginImagesGetImages,
  PluginImagesListStyles,
  type ImageRow,
} from "../../graphql/operations.ts";
import { englishDescription, toBoardItem } from "./board.ts";
import type { ExerciseImageDetail, ImageStyle } from "./types.ts";

/** The default style (`is_default`), else the first by code. */
export async function defaultStyle(backend: BackendClient): Promise<ImageStyle> {
  const { images_styles: styles } = await backend.graphql(PluginImagesListStyles);
  const style = styles.find((s) => s.is_default) ?? styles[0];
  if (!style) throw new Error("The backend has no image style.");
  return style;
}

/** The style with this code. */
export async function styleByCode(backend: BackendClient, code: string): Promise<ImageStyle> {
  const { images_styles: styles } = await backend.graphql(PluginImagesListStyles);
  const style = styles.find((s) => s.code === code);
  if (!style) throw new Error(`The backend has no image style ${code}.`);
  return style;
}

/** The style with this id. */
export async function styleById(backend: BackendClient, id: string): Promise<ImageStyle> {
  const { images_styles: styles } = await backend.graphql(PluginImagesListStyles);
  const style = styles.find((s) => s.id === id);
  if (!style) throw new Error(`The backend has no image style with id ${id}.`);
  return style;
}

export async function getExercise(backend: BackendClient, exoId: number, styleId: string): Promise<ExerciseImageDetail> {
  const data = await backend.graphql(PluginImagesGetExercise, { exoId, styleId });
  const exercise = data.catalog_exercises[0];
  if (!exercise) throw new Error(`Exercise #${exoId} not found in the catalog.`);
  const images = data.images_exercise_images;
  const description = englishDescription(exercise.localizations) || null;
  return {
    ...toBoardItem(exercise, images, data.images_exercise_options_by_pk?.two_frames, description),
    images,
  };
}

/** Exercise images by id; ids that are not exercise images are missing from the map. */
export async function imagesById(backend: BackendClient, ids: string[]): Promise<Map<string, ImageRow>> {
  if (!ids.length) return new Map();
  const { images_exercise_images: rows } = await backend.graphql(PluginImagesGetImages, { ids: [...new Set(ids)] });
  return new Map(rows.map((row) => [row.id, row]));
}

/** The frame an image is or was made for: its position, else params.target_position. */
export function frameOf(image: Pick<ImageRow, "position" | "params">): number | null {
  if (image.position != null) return image.position;
  const target = image.params?.target_position;
  return typeof target === "number" && [0, 1, 2].includes(target) ? target : null;
}
