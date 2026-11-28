# twinfit-support (Claude Code plugin)

Support work done by a Claude Code agent instead of the web UI. The plugin has two parts:

- **Skills**, one per module, in `skills/<module>/SKILL.md`: how to do the work and the rules learned from the product owner's reviews.
- **MCP server** `twinfit-support`, in `mcp/`: the tools, one module per Support domain (`mcp/src/modules/<module>/`), named `<module>_<action>`. It calls the Support web app's own API (`/api/...`) as a staff member, so Support's checks, GraphQL documents (production runs with the allow-list on) and error messages stay in one place.

| Module | Skill | Tools |
|---|---|---|
| `images` | `twinfit-support:images` | `images_list_exercises`, `images_get_exercise` (read-only for now) |

## Install

From a Claude Code session in this repo:

```
/plugin marketplace add ./
/plugin install twinfit-support@twinfit-support
```

Plugins from a repo marketplace are not installed in Anthropic-hosted cloud sessions; there, the skills and the server need to be wired in the repo's `.claude/` and `.mcp.json` instead (not done yet).

## Configure

The server reads these variables from the environment, then from `~/.config/twinfit-support/.env` (or the file named by `TWINFIT_SUPPORT_ENV_FILE`):

| Variable | Value |
|---|---|
| `NHOST_SUBDOMAIN`, `NHOST_REGION` | The Nhost project (production or a test one) |
| `TWINFIT_STAFF_PAT` | Personal access token of a staff account (Nhost Auth). Keep it out of the repo |
| `TWINFIT_SUPPORT_URL` | Optional: Support base URL, default `https://twinfit-support.vercel.app`; `http://localhost:3000` for `next dev` |

The token is exchanged for a short-lived staff access token on first use and renewed before it expires. The server starts without configuration; a tool call then says what is missing.

## Develop

```
cd plugins/twinfit-support/mcp
npm ci
npm run check   # types, tests, and that dist/server.mjs matches the sources
npm run build   # rebuild dist/server.mjs after a change, and commit it
```

`dist/server.mjs` is committed because an installed plugin is a copy of this folder without `node_modules`. A new module: a folder under `mcp/src/modules/`, its entry in `MODULES` (`mcp/src/server.ts`), its skill under `skills/`, and a row in the table above.
