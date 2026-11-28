# TwinFIT-support

Internal operations webapp of TwinFIT (Next.js App Router, React, TypeScript, Nhost Auth): user support (lookup, plan, activity, grants) and exercise catalog / taxonomy administration for staff and admins. It reads and writes through the Nhost backend in [TwinFIT-backend](https://github.com/TwinFit-fr/TwinFIT-backend), the schema and contract source of truth.

## Shared rules

The rules shared by every TwinFIT repo (git workflow, local CI, deployment, versioning, ClickUp tickets) live in **TwinFIT-workspace-rules**:

- GitHub: [TwinFit-fr/TwinFIT-workspace-rules](https://github.com/TwinFit-fr/TwinFIT-workspace-rules) — start with [`AGENTS.md`](https://github.com/TwinFit-fr/TwinFIT-workspace-rules/blob/main/AGENTS.md), details in [`rules/`](https://github.com/TwinFit-fr/TwinFIT-workspace-rules/tree/main/rules).
- Local checkout: the sibling folder `../TwinFIT-workspace-rules` (`AGENTS.md`, `rules/`).

Read them before committing, opening a PR or touching a release.

## This repo

There is no `docs/AGENTS.md`; see [`README.md`](README.md) for setup, modules and checks. Since 1.3.0 TwinFIT-support uses release branches (`release/vX.Y.0` from `main`, first commit the version bump in `package.json`; `feature/` and `fix/` branches come from the open release and go back to it by PR; the release goes to `main` by PR), as in the workspace rules. No changelog fragments yet: PRs edit `## [Unreleased]` in `CHANGELOG.md`. Local checks: `npm ci`, `npm run lint`, `npm test`, `npm run build`, and for a change under `plugins/twinfit-support/mcp/`: `npm ci && npm run check` there.

## Claude Code

The repo is also a plugin marketplace (`.claude-plugin/marketplace.json`) with the plugin **twinfit-support** in `plugins/twinfit-support/`: Support work done by an agent, one skill per module plus a local MCP server that talks to the backend directly (Hasura GraphQL and Nhost Storage) with a staff token; it does not need Support's web app. Its README covers install, configuration and adding a module.

The repo ships a TypeScript language server for Claude Code: a plugin in `.claude/skills/typescript-lsp/` that runs `typescript-language-server` from `node_modules` (a devDependency). After `npm ci` and trusting the folder, a session opened at the repo root has the LSP tool (references, go to definition, hover, type errors after edits) with no global install.

- Right after a session starts, the server may still be indexing: a reference search that returns only the declaration is incomplete. Confirm with grep, or repeat it a moment later.
