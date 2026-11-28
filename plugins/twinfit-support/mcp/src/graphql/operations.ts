/**
 * Every GraphQL document the plugin sends, and only here. Production runs Hasura with the
 * allow-list on, so each document is a fixed, named operation (name prefixed `Plugin`, unique
 * across clients) that the backend lists from `graphql-manifest/plugin-current.json`
 * (`npm run graphql-manifest` writes it, `npm run check` fails when it is stale). An `Operation`
 * can only be made by `operation()` below, so `BackendClient.graphql` never sends a document
 * built anywhere else.
 */
declare const operationBrand: unique symbol;

/** A named document with the shape of its result and variables. */
export type Operation<TData, TVariables extends Record<string, unknown> | undefined = undefined> = {
  readonly name: string;
  readonly query: string;
  readonly [operationBrand]: [TData, TVariables];
};

/** Every operation defined in this module, in definition order (read by the manifest script). */
export const OPERATIONS: { readonly name: string; readonly query: string }[] = [];

function operation<TData, TVariables extends Record<string, unknown> | undefined = undefined>(
  query: string,
): Operation<TData, TVariables> {
  const name = /^\s*(?:query|mutation)\s+([_A-Za-z][_0-9A-Za-z]*)/.exec(query)?.[1];
  if (!name) throw new Error(`GraphQL document without an operation name: ${query.slice(0, 60)}`);
  const op = { name, query };
  OPERATIONS.push(op);
  return op as unknown as Operation<TData, TVariables>;
}

// --- images -------------------------------------------------------------------------------------
// Mirrors what Support reads in src/lib/images/queries.ts (listStyles, listImageExercises,
// getImageExercise), limited to the fields the tools use. Role staff selects all of them.

export type StyleRow = { id: string; code: string; name: string; published: boolean; is_default: boolean };

/** The image styles, by code (the default one is `is_default`). */
export const PluginImagesListStyles = operation<{ images_styles: StyleRow[] }>(`query PluginImagesListStyles {
  images_styles(order_by: [{ code: asc }]) { id code name published is_default }
}`);

export type BoardImageRow = {
  exo_id: number;
  subject: "man" | "woman";
  position: number | null;
  active: boolean;
  review_status: "pending" | "approved" | "rejected";
  drawing_id: string;
  start_drawing_id: string | null;
};

/** Every catalog exercise with its frames in one style: what the Images board needs. */
export const PluginImagesListExercises = operation<
  {
    images_exercise_options: { exo_id: number; two_frames: boolean }[];
    catalog_exercises: { exo_id: number; display_name: string; active: boolean }[];
    images_exercise_images: BoardImageRow[];
  },
  { styleId: string }
>(`query PluginImagesListExercises($styleId: uuid!) {
  images_exercise_options { exo_id two_frames }
  catalog_exercises(order_by: [{ exo_id: asc }]) { exo_id display_name active }
  images_exercise_images(where: { style_id: { _eq: $styleId } }) {
    exo_id subject position active review_status drawing_id start_drawing_id
  }
}`);

export type ExerciseImageRow = BoardImageRow & {
  id: string;
  file_id: string;
  image_url: string;
  created_at: string;
  params: { target_position?: number | null } | null;
};

/** One exercise with its description and every frame in one style. */
export const PluginImagesGetExercise = operation<
  {
    images_exercise_options_by_pk: { two_frames: boolean } | null;
    catalog_exercises: {
      exo_id: number;
      display_name: string;
      active: boolean;
      localizations: { locale: string; description: string | null }[];
    }[];
    images_exercise_images: ExerciseImageRow[];
  },
  { exoId: number; styleId: string }
>(`query PluginImagesGetExercise($exoId: Int!, $styleId: uuid!) {
  images_exercise_options_by_pk(exo_id: $exoId) { two_frames }
  catalog_exercises(where: { exo_id: { _eq: $exoId } }, limit: 1) {
    exo_id display_name active
    localizations { locale description }
  }
  images_exercise_images(
    where: { exo_id: { _eq: $exoId }, style_id: { _eq: $styleId } }
    order_by: [{ active: desc }, { position: asc_nulls_last }, { created_at: desc }]
  ) {
    id exo_id subject file_id image_url position active review_status drawing_id start_drawing_id created_at params
  }
}`);
