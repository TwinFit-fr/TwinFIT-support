import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { StaffSession } from "./auth.ts";
import { loadConfig } from "./config.ts";
import { SupportApi } from "./support-api.ts";

/** What every module gets: the Support API, created on first use so the server starts unconfigured. */
export type ModuleContext = {
  api(): SupportApi;
};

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
  let api: SupportApi | null = null;
  return {
    api() {
      if (!api) {
        const config = loadConfig(process.env, loginCommand);
        api = new SupportApi(config.supportUrl, new StaffSession(config));
      }
      return api;
    },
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
