---
name: images
description: Review, generate and publish TwinFIT exercise frame sequences (Start / End, or Start / Mid / End) that the app plays as a looping GIF, with the twinfit-support MCP tools (images_*). Use before judging, generating, reordering or publishing any exercise frames, or catalog reference images of equipment and supports.
---

# TwinFIT exercise frames (GIF)

Every rule here comes from the product owner's review of real cases. Add a rule each time a review corrects a mistake, with the case that taught it.

## Tools (module `images` of the twinfit-support MCP server)

| Tool | What it does | Writes |
|---|---|---|
| `images_list_exercises` | Exercises by sequence state (filters: review status, board status, a subject not in the app, name or #id) | nothing |
| `images_get_exercise` | One exercise's live frames and candidates per subject, with ids, review status, the Start each Mid/End was drawn on, and the app's loop timing (`app_loop`); `show_images` / `show_candidates` return the frames as images | nothing |
| `images_draft_frame` | Drafts one frame (Start, Mid or End) with the backend's image edit: your prompt sent **as is**, the default style's params (a call may override `quality` only), inputs = exercise image ids or Storage file ids, the frame to edit first. 1 or 2 variants (default 2), 30–90 s, billed by OpenAI | local PNGs only |
| `images_check_frames` | Pixel checks of a sequence: transparent background, floor shadow, and how far a static region (a band or a box) moved against the Start, with the best dx/dy. Optional fixes (translate, remove the floor shadow) | new local PNGs only |
| `images_save_candidates` | **Only after the product owner's yes on the animated preview** (`validated_by_product_owner: true`): uploads the validated PNGs to Storage and inserts them as pending, inactive candidates, each Mid/End tied to its Start | Storage + `images.exercise_images` |
| `images_publish_sequence` | **Only on the product owner's explicit yes to publish**: makes Start (+ Mid) + End live, refused when the live frames changed since you looked | the live sequence |

The server talks to the backend directly (Hasura GraphQL, Nhost Storage, the Function `admin-image-draft`) as a staff member; Support is not involved. Setup is in the plugin README.

**Work folder**: drafts, fixed copies and stored frames downloaded for a check are PNG files in `~/.cache/twinfit-support/drafts/<exo_id>/<subject>/` (or `$TWINFIT_SUPPORT_WORK_DIR`), each with a `.json` sidecar (prompt, inputs, params, usage, fixes). Names carry the time, the frame and the variant (`20261128-214901-end-v1.png`); a fix is a new file (`…-fixed.png`), never an overwrite. Only files with a sidecar can be saved.

## 1. How the app plays a sequence

Source: TwinFIT-UI `kotlin/ui/src/commonMain/kotlin/com/twinfit/ui/feature/exercise/ExerciseFrame.kt` (`gifPlaybackOrder`, `frameHoldMs`, loop 1800 ms). `images_get_exercise` returns it as `app_loop`.

- 2 frames (`two_frames`): **Start ↔ End**, 900 ms each.
- 3 frames: loop **Start → Mid → End → Mid → Start …**, holding Start 600 ms, Mid 300 ms, End 600 ms, Mid 300 ms. Hard cuts, no crossfade.

Consequences:

- Judge a sequence **played in that loop** (an animated preview with these timings), never as still images read left to right.
- With 2 frames, which one is Start and which is End makes no visible difference. **Swapping Start and End is never a fix** for a two-frame exercise. (Case 88 Barbell Good Morning, 2026-11-28: "reversed" was not a defect.)
- The catalog text describes one repetition ("stand tall, step back…"). It does not decide which frame is Start: the conventions below do.

## 2. How many frames, and what each one shows

**Two frames by default**: Start and End are the two ends of the movement at its **full range** (the bottom and the top of a squat, arms fully extended and fully bent in a curl). The movement must be executed correctly: joint angles, path of the load and posture as a coach would demand them.

**Three frames only** when one of these holds:

- **Alternating or unilateral exercises done side by side** (lunges, alternating curls, cross-body hammer curl, step-ups…): **Start = one side at the peak**, **Mid = neutral** (standing, both arms down), **End = the OTHER side at the peak**. The loop then shows left, neutral, right, neutral.
  - Start and End must be **different sides**. Same side in both is a defect: regenerate End with the opposite limb. (Case 18 Reverse Lunge, man.)
  - A sequence that starts at the peak with the neutral pose as Mid is CORRECT. Do not "fix" it into neutral → half → peak. (Cases 18 Reverse Lunge woman and 28 Cross-Body Hammer Curl woman, 2026-11-28.)
- **A jump in the movement**: a middle position that is not between Start and End, so two frames cannot suggest it (a burpee, a clean).

Any other exercise with three frames is a candidate to go back to two (the exercise's "two frames" option in Support, `images.exercise_options.two_frames`). Changing it changes what the app plays: propose it, never do it without the product owner's yes.

## 3. What moves and what stays still

Before writing a prompt, list for the exercise what is **static** and what is **dynamic**, and give both to the image model as explicit instructions.

- **Support is static**: bench, rack, pull-up bar, parallel bars, machine frame, seat, pads, foot platform, cable tower. It keeps exactly the same place, size and angle in every frame.
- **Equipment is dynamic**: the load the hands or the body move (dumbbell, barbell, kettlebell, cable handle, band, machine lever arm, sled). It follows the body along the movement's path.
- **Static body parts**: detect which parts do not move in the exercise and say so: feet planted (squat, deadlift, standing curl), hips on the seat (seated row, machine press), back on the pad (hack squat, bench press), hands on the bar (pull-up: the hands stay, the body moves). Everything else is free to move.
- **Cable machines and weight stacks**: the stack moves with the movement. In the concentric phase (pulling) the selected plates rise; in the eccentric phase (releasing) they come down. The pin fixes the load: the plates above the pin rise together, and the pin's plate and everything below it stay where they are. So Start (released) shows the stack at rest, and End (contracted) shows the top block lifted with the lower plates still on the stack. The cable stays taut and follows the handle.
- **The athlete fits the equipment**: seated on the seat, back on the pad, hands on the handles, feet on the platform, aligned with the machine's movement axis, never floating or crossing it. (Case 113 Band-Assisted Pull-Up: the head must never cross or overlap the bar; at the top the chin is just above it with the head in front of it. Keep the legs extended, feet in the band: a bent knee reads as odd in the loop.)
- **No contradictory instructions**: every line of the prompt must agree with the pose asked for. Never "keep the legs fixed" for a leg exercise, never "do not move the arms" for a curl. (Case 202 Machine Hack Squat, woman: Support's prompt locked "feet, legs" to the Start, and the model returned the Start unchanged for a squat.)

## 4. Reference images for repeated equipment and supports

When a support or an equipment item appears in several exercises (a cable tower, a hack squat machine, a flat bench, a pull-up rack), generate **one reference image** of it in the house style first, have the product owner validate it, and send it as a reference input to every exercise that uses it, so the whole catalog draws it the same way. Support keeps these per style (style equipment and style supports); reuse the one there when it exists and is right.

## 5. Style defects that are always worth fixing

- Floor shadows or a grey patch under the feet (the style asks for a transparent background with no shadow). Remove them: drop semi-transparent pixels near the floor that are not next to an opaque edge (`images_check_frames`, fix `remove_shadow`).
- Static parts that jump between frames (section 3). Measure the shift of the static region against Start (`images_check_frames`, `static_band` / `static_box`) and translate the frame when it has no equipment; otherwise regenerate.

## 6. Workflow

**Change only what is broken.** Keep every frame that is right, and reuse an existing correct frame instead of generating one. Each step below says which tool to use; never skip the preview and the product owner's yes.

### Step 1. Analyse the exercise

1. `images_get_exercise` (with `show_images`): the description, two or three frames, the live frames and candidates per subject, `app_loop`.
2. Before calling a sequence wrong, play it with the app's timing (section 1) and check it against sections 2 and 3. When unsure whether something is a convention or a defect, ask the product owner.
3. Write down, for this exercise: the frame count and what each frame shows (section 2); the **static** parts (support, planted body parts) and the **dynamic** ones (equipment, the moving limbs), cables, pulleys and weight stacks (section 3); and the references to send: the validated reference image of the support or equipment (section 4) and, as a pose guide, the approved frame of the other subject when it is right. Their ids come from `images_get_exercise` (exercise images) or Support's style equipment and supports (Storage file ids).
4. Decide what to regenerate: which frames, which subjects. A frame that is right stays.

### Step 2. Draft

`images_draft_frame` with `exo_id`, `subject`, `position` (0 Start, 1 Mid, 2 End), the `prompt` and the `inputs`:

- **Input 1 = the frame to edit** (character, support and framing), then the references. Inputs must already be in Storage: exercise image ids or Storage file ids. A local draft cannot be an input.
- The prompt is sent exactly as you write it (no system prompt, no directive, no logo is added): give explicit joint angles, the static parts and the dynamic parts (section 3), with no contradiction between them.
- Parameters come from the default style (model, size, quality, transparent background). Override `quality` for one call when needed; never ask for a style change.
- Look at the variants it returns. Keep the paths of the ones worth checking; drop the rest.
- **A new Start and its Mid/End**: a Mid/End is best drawn on its Start, but a draft is not in Storage. Either draft the Mid/End from the current Start and validate the whole new sequence together (they are saved in one call and go with the new Start), or get the new Start validated first (preview it with the current End), save it (step 5), and draft the Mid/End from its image id.

### Step 3. Check and fix

`images_check_frames` with the sequence in play order, **the Start first** (local paths of drafts, image ids of the live frames you keep), and the static region from step 1: `static_band` (for example `bottom` with `band_size` 0.15–0.25 for planted feet or a foot platform) or `static_box` (fractions of the image, around a machine or a bench).

- `transparency.background_transparent` false, or `border_non_transparent` above 0: the background is not the style's transparent one. Regenerate.
- `floor_shadow.detected`: remove it with the fix `remove_shadow` (section 5).
- `static_shift`: `dx`/`dy` is how far the static region moved against the Start. When it is not `aligned` and the region has **no equipment**, apply `static_shift.correction` as a `translate` fix; otherwise regenerate (section 5). Re-run the check on the fixed file: it must come back `aligned`.
- Fixes write new files (`…-fixed.png`, with the sidecar); inputs are never changed. Use the fixed files from here on.

### Step 4. Animated preview, then ask

Nothing is validated from still images or from your own judgment alone (case: the 2026-11-28 pilot, judged 5/5 from stills and rejected once seen moving).

- Run `/design` (a Design canvas artifact) with the before and after sequences animated side by side, with the app's timing from section 1 (2 frames: 900/900 ms; 3 frames: 600/300/600/300 ms; hard cuts), a pause button and the frame thumbnails under each animation.
- Build it from the local PNGs: the checked drafts (and fixes), and the live frames you keep (`images_check_frames` downloads them as PNG to the work folder: `stored-<frame>-<id>.png`). Upload the frames as the canvas's assets (no `data:` URIs) and say on the page which frames are new.
- Then ask the product owner. A "no" or a correction goes back to step 2 (and becomes a rule in this skill when it teaches one).

### Step 5. Save the validated frames

Only on the product owner's yes to exactly the frames shown: `images_save_candidates` with `validated_by_product_owner: true`, `exo_id`, `subject` and the validated files (`path`, `position` when it differs from the drafted one).

- **Download from Nhost freely; upload only what the product owner validated.** Until this step there is no Storage upload and no `images.exercise_images` row.
- Each frame is uploaded as the PNG that was shown and inserted as a pending, inactive candidate (no position) with the prompt, the inputs, the style params used and a plugin marker.
- A Mid or End must be drawn on the Start it is published with (`start_drawing_id`), or the publish is refused. The tool ties it to the Start saved in the same call, else to the Start it was drafted from (input 1); pass `start_image_id` when neither is the Start of the validated sequence. Check that `start_drawing_id` in the answer has no `warning`.
- A fixed copy of a live frame is saved like Support's frame alignment (same drawing, same Start as its source).

### Step 6. Publish

On the product owner's explicit yes to publish: `images_publish_sequence` with `start_id`, `end_id`, `mid_id` (three-frame exercises only; refused for two-frame ones) and `expected_live`, the live frame ids per slot you showed (`images_get_exercise`). It calls `images.publish_exercise_sequence` (what Support's Publish sequence calls): the frames become the active, approved Start / Mid / End in one transaction and the subject's other live frames are retired. It is refused when the live frames changed since you looked (read the exercise again and ask again), when a Mid / End was drawn on another Start, or when a frame was rejected in review. Then `images_get_exercise` to confirm the subject is `published`.
