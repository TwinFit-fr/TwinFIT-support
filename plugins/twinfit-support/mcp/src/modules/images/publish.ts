// images_publish_sequence: makes a sequence live (backend function images.publish_exercise_sequence,
// what Support's Publish sequence calls), after checking that the live frames are still the ones
// the caller looked at (Support's expectedLive check, src/app/api/images/sequences/route.ts).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { BackendClient } from "../../core/backend.ts";
import { jsonResult, safely, type ModuleContext } from "../../core/module.ts";
import { PluginImagesLiveFrames, PluginImagesPublishSequence } from "../../graphql/operations.ts";
import { imagesById } from "./data.ts";
import { POSITION_SLUG } from "./workdir.ts";

export type LiveFrames = { start: string | null; mid: string | null; end: string | null };

export type PublishArgs = {
  start_id: string;
  end_id: string;
  mid_id?: string | null;
  expected_live: LiveFrames;
};

const SLOTS = ["start", "mid", "end"] as const;

export const LIVE_CHANGED_MESSAGE =
  "Refused: the live frames of this subject changed since you looked (someone published in Support or another session). Nothing was published. Read the exercise again (images_get_exercise), check the sequence with the product owner, then publish with the new live frames as expected_live.";

const PUBLISH_ERRORS: [string, string][] = [
  ["start_and_end_required", "A Start and an End are required."],
  ["frames_must_differ", "Each slot needs a different image."],
  ["image_not_found", "One of the images no longer exists. Read the exercise again."],
  ["mid_image_required", "This exercise uses three frames: a Mid is required."],
  ["two_frame_exercise_has_no_mid", "This exercise uses two frames (Start + End): publish without a Mid."],
  ["frames_of_another_sequence", "Every frame must be of the same style, exercise and subject."],
  ["insufficient_privilege", "Only staff can publish a sequence."],
  ["staff-only", "Only staff can publish a sequence."],
];

/** The publish function's error in words (as Support's publishErrorMessage). */
export function publishErrorMessage(raw: string, labelOf: (imageId: string) => string | null): string {
  const rejected = /frame_rejected(?::\s*([0-9a-f-]{36}))?/i.exec(raw);
  if (rejected) {
    return `${(rejected[1] && labelOf(rejected[1])) || "A frame"} was rejected in review: pick another frame, or set it back to pending in Support first.`;
  }
  const drawn = /frame_drawn_on_another_start(?::\s*([0-9a-f-]{36}))?/i.exec(raw);
  if (drawn) {
    return `${(drawn[1] && labelOf(drawn[1])) || "A Mid or End"} was drawn on a different Start than the one given (start_drawing_id). Publish it with the Start it was drawn on, or save a frame drawn on this Start.`;
  }
  return PUBLISH_ERRORS.find(([code]) => raw.includes(code))?.[1] ?? raw;
}

export async function publishSequence(backend: BackendClient, args: PublishArgs): Promise<CallToolResult> {
  const start = (await imagesById(backend, [args.start_id])).get(args.start_id);
  if (!start) throw new Error(`No exercise image has the id ${args.start_id} (the Start).`);

  // Read the live frames now: another session may have published since the caller looked.
  const { images_exercise_images: live } = await backend.graphql(PluginImagesLiveFrames, {
    styleId: start.style_id,
    exoId: start.exo_id,
    subject: start.subject,
  });
  const byPosition = new Map(live.filter((img) => img.position != null).map((img) => [img.position as number, img.id]));
  const actual: LiveFrames = { start: byPosition.get(0) ?? null, mid: byPosition.get(1) ?? null, end: byPosition.get(2) ?? null };
  if (SLOTS.some((slot) => (args.expected_live[slot] ?? null) !== actual[slot])) {
    throw new Error(`${LIVE_CHANGED_MESSAGE} Live now: ${JSON.stringify(actual)}.`);
  }

  const midId = args.mid_id ?? null;
  try {
    const data = await backend.graphql(PluginImagesPublishSequence, { startId: args.start_id, endId: args.end_id, midId });
    return jsonResult({
      exo_id: start.exo_id,
      subject: start.subject,
      published: data.images_publish_exercise_sequence.map((img) => ({
        id: img.id,
        frame: img.position == null ? null : POSITION_SLUG[img.position],
        review_status: img.review_status,
        active: img.active,
        start_drawing_id: img.start_drawing_id,
      })),
      replaced: actual,
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const labelOf = (id: string) =>
      id === args.start_id ? "The Start" : id === midId ? "The Mid" : id === args.end_id ? "The End" : null;
    throw new Error(`Not published: ${publishErrorMessage(raw, labelOf)}`);
  }
}

const liveId = z.string().uuid().nullable();

export function registerPublishSequence(server: McpServer, ctx: ModuleContext) {
  server.registerTool(
    "images_publish_sequence",
    {
      title: "Publish a frame sequence",
      description:
        "Makes a sequence live in the app: the given Start, End and Mid (only for an exercise with three frames) become the active, approved frames of their subject, in one transaction, and the subject's other live frames are retired. Call it ONLY on the product owner's explicit yes to publish exactly these frames. expected_live is the live frame ids you showed (from images_get_exercise); the publish is refused when they changed since. The backend refuses a Mid / End drawn on another Start and rejected frames.",
      inputSchema: {
        start_id: z.string().uuid(),
        end_id: z.string().uuid(),
        mid_id: z.string().uuid().nullish().describe("Three-frame exercises only"),
        expected_live: z
          .object({ start: liveId, mid: liveId, end: liveId })
          .describe("The live frame ids per slot when you looked (null where there was none)"),
      },
    },
    (args) => safely(() => publishSequence(ctx.backend(), args as PublishArgs)),
  );
}
