import { homedir } from "node:os";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { StaffSession } from "./auth.ts";
import { BackendClient, backendUrls } from "./backend.ts";
import { loadConfig } from "./config.ts";

/** What every module gets: the backend client, created on first use so the server starts unconfigured. */
export type ModuleContext = {
  backend(): BackendClient;
  /** Local folder for files the tools write (drafts, fixes, downloaded frames), never uploaded by itself. */
  workDir(): string;
};

/** TWINFIT_SUPPORT_WORK_DIR, else ~/.cache/twinfit-support/drafts. */
export function workDirPath(env: NodeJS.ProcessEnv = process.env): string {
  return env.TWINFIT_SUPPORT_WORK_DIR || join(homedir(), ".cache", "twinfit-support", "drafts");
}

/**
 * One Support domain (images, catalog, …). A module registers its own tools, each named
 * `<module>_<action>`, and has its skill in `skills/<module>/SKILL.md` of the plugin.
 */
export type ToolkitModule = {
  name: string;
  register(server: McpServer, ctx: ModuleContext): void;
};

/** `loginCommand`: how to run this plugin's login, quoted when the staff token is missing. */
export function createContext(loginCommand?: string): ModuleContext {
  let backend: BackendClient | null = null;
  return {
    backend() {
      if (!backend) {
        const config = loadConfig(process.env, loginCommand);
        backend = new BackendClient(backendUrls(config.nhostSubdomain, config.nhostRegion, config.nhostPort), new StaffSession(config));
      }
      return backend;
    },
    workDir: () => workDirPath(process.env),
  };
}

/** A tool result with one JSON text block. */
export function jsonResult(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

/** Runs a tool body and turns a thrown error into an MCP error result the agent can read. */
export async function safely(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    return {
      isError: true,
      content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
    };
  }
}
