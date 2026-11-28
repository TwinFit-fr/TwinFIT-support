# twinfit-support (Claude Code plugin)

Support work done by a Claude Code agent instead of the web UI. The plugin has two parts:

- **Skills**, one per module, in `skills/<module>/SKILL.md`: how to do the work and the rules learned from the product owner's reviews.
- **MCP server** `twinfit-support`, in `mcp/`: the tools, one module per Support domain (`mcp/src/modules/<module>/`), named `<module>_<action>`. It talks to the backend only, as the staff member who logged in: Hasura GraphQL (`https://<subdomain>.hasura.<region>.nhost.run/v1/graphql`), Nhost Storage (`https://<subdomain>.storage.<region>.nhost.run/v1/files`) and Nhost Functions (`https://<subdomain>.functions.<region>.nhost.run/v1/<name>`), with the staff access token and `x-hasura-role: staff` (`admin` for an account that has it, as Support does). The Support web app is not needed: the plugin and Support are two independent clients of the backend, and the backend's permissions for role `staff` decide what the plugin can read and write.

```
plugin (local MCP server, staff token from the login)
  ├─ Function admin-image-draft   drafts a frame (OpenAI, the style's params); stores nothing
  ├─ Hasura GraphQL, role staff   frames, styles, catalog names; insert candidates; publish a sequence
  └─ Nhost Storage                frame images; upload validated frames
```

**GraphQL documents**: production runs Hasura with the allow-list on, so every document the plugin sends lives in one module, `mcp/src/graphql/operations.ts`, as a fixed operation named `Plugin…` (unique across clients). `npm run graphql-manifest` writes them to `mcp/graphql-manifest/plugin-current.json` (the same format as Support's `graphql-manifest/support-current.json`); the backend registers that file in its allow-list (`nhost/allow-list/manifests/`). A new or changed document works in production only after the backend release that lists it is deployed: until then the tool's error says the operation is not in the allow-list.

| Module | Skill | Tools |
|---|---|---|
| `images` | `twinfit-support:images` | see below |

### `images` tools

| Tool | Arguments | Writes |
|---|---|---|
| `images_list_exercises` | filters `review`, `status`, `missing_subject`, `query`, `limit` | nothing |
| `images_get_exercise` | `exo_id`, `subject?`, `show_images`, `show_candidates`, `image_width` | nothing |
| `images_draft_frame` | `exo_id`, `subject`, `position` (0/1/2), `prompt` (sent as is), `inputs` (exercise image ids or Storage file ids, the frame to edit first), `n?` (1-2, default 2), `quality?`, `preview_width` | local PNGs in the work folder |
| `images_check_frames` | `frames` (local paths and/or image ids, the Start first), `static_band` + `band_size` or `static_box`, `max_shift`, `fixes?` (`frame`, `translate {dx, dy}`, `remove_shadow`) | new local PNGs (fixes, downloaded frames) |
| `images_save_candidates` | `validated_by_product_owner: true`, `exo_id`, `subject`, `frames` (`path`, `position?`, `start_image_id?`) | Storage bucket `exercise-images` (PNG) + pending, inactive `images.exercise_images` rows |
| `images_publish_sequence` | `start_id`, `end_id`, `mid_id?`, `expected_live {start, mid, end}` | the live sequence (`images_publish_exercise_sequence`) |

Saving and publishing happen only on the product owner's explicit yes after the animated `/design` preview; the skill gives the workflow. `images_draft_frame` needs the backend Function `admin-image-draft` (backend 2.14.0); each call is billed by OpenAI and takes 30-90 s.

**Work folder**: drafts, fixed copies and stored frames downloaded for a check are PNG files in `~/.cache/twinfit-support/drafts/<exo_id>/<subject>/` (`TWINFIT_SUPPORT_WORK_DIR` to move it), each with a `.json` sidecar (prompt, inputs, params, usage, fixes) that `images_save_candidates` reads. Files are never overwritten; delete old drafts by hand when you like.

**Stored format**: frames are saved as the PNG the Function returned and the product owner validated (lossless, no conversion step). Support accepts PNG (its upload and file proxy checks), the Function accepts it as an input, and the app loads frames through Storage, which resizes PNG like WebP (a resized PNG stays PNG, so it weighs more than a WebP frame's thumbnail until the app asks Storage for `f=webp`). Stored frames are read for a check as PNG through Storage's `f=png` conversion.

## Install

No checkout needed: Claude Code clones the marketplace from GitHub with your git credentials (`gh auth login` is enough for this private repo). From any Claude Code session:

```
/plugin marketplace add TwinFit-fr/TwinFIT-support#release/v1.3.0
/plugin install twinfit-support@twinfit-support
```

`#release/v1.3.0` follows the open release; without it the marketplace follows `main`. From a local checkout, `/plugin marketplace add <path to the checkout>` works too.

**Updates**: `plugin.json` has no `version` on purpose, so the plugin's version is the commit and every pushed change reaches you with `/plugin marketplace update twinfit-support` (or "Update marketplace" in `/plugin`), then `/reload-plugins`. Auto-update is off by default for GitHub marketplaces; turn it on in `/plugin` → Marketplaces.

Plugins from a repo marketplace are not installed in Anthropic-hosted cloud sessions; there, the skills and the server need to be wired in the repo's `.claude/` and `.mcp.json` instead (not done yet).

## First use

Installing the plugin gives no access yet: each person logs in once with their own staff account.

1. Install (above).
2. In **your own terminal** (not through Claude: it asks for the code sent to your email), run the login that comes with the plugin:

   ```
   node ~/.claude/plugins/marketplaces/twinfit-support/plugins/twinfit-support/mcp/dist/login.mjs
   ```

   It asks for:
   - the **Nhost subdomain** and **region** of the project (ask the team; they are not in the repo). Values already saved are offered in brackets: press Enter to keep them.
   - a **staff token**: paste one (it is not shown while you type), or press Enter to create one: it asks for your staff email, sends you a code by email (the same sign-in as Support's login) and creates a Nhost personal access token valid 90 days (`--days N` for another length, up to 365).

   It checks that the account has the staff or admin role, then saves the three values in `~/.config/twinfit-support/.env` (folder 700, file 600, created if missing). It prints nothing secret. Run it again when the token expires.

   - `~/.claude/plugins/marketplaces/twinfit-support/` is where Claude Code keeps the marketplace it cloned; if your install lives elsewhere, ask the plugin anything first: its error message gives the exact path of its login. From a local checkout of this repo: `node plugins/twinfit-support/mcp/dist/login.mjs`.
3. Check: `/mcp` shows `twinfit-support` connected; then ask Claude, for example, "list the exercises with pending images".

## Configuration

The server reads these variables from the environment, then from `~/.config/twinfit-support/.env` (or the file named by `TWINFIT_SUPPORT_ENV_FILE`). The login writes the first three; you never need to edit the file by hand. None of them is in the repo.

| Variable | Value |
|---|---|
| `TWINFIT_STAFF_PAT` | Personal access token of a staff account (Nhost Auth). Required. Keep it out of the repo |
| `NHOST_SUBDOMAIN`, `NHOST_REGION` | The Nhost project (production or a test one). Required; the Auth, Hasura, Storage and Functions URLs come from them |
| `TWINFIT_NHOST_PORT` | Local stack only: the HTTPS port of a local Nhost stack that is not on 443 (e.g. `8443`, with `NHOST_SUBDOMAIN=local`, `NHOST_REGION=local`). Unset otherwise |
| `TWINFIT_SUPPORT_WORK_DIR` | Optional: the images work folder (default `~/.cache/twinfit-support/drafts`) |

The token is exchanged for a short-lived staff access token on first use and renewed before it expires. The server starts without them; a tool call then says what is missing and the exact login command.

## Develop

```
cd plugins/twinfit-support/mcp
npm ci
npm run check             # types, tests, the GraphQL manifest, and that dist/ matches the sources
npm run graphql-manifest  # rewrite graphql-manifest/plugin-current.json after changing a document, and commit it
npm run build             # rebuild dist/server.mjs and dist/login.mjs after a change, and commit them
```

`dist/` is committed because an installed plugin is a copy of this folder without `node_modules`. A new module: a folder under `mcp/src/modules/`, its entry in `MODULES` (`mcp/src/server.ts`), its skill under `skills/`, and a row in the table above.
