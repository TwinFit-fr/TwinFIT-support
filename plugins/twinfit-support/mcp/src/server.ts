import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createContext, type ToolkitModule } from "./core/module.ts";
import { imagesModule } from "./modules/images/index.ts";

/** Every Support domain the server exposes. Add a module here and its skill under skills/. */
export const MODULES: ToolkitModule[] = [imagesModule];

const server = new McpServer(
  { name: "twinfit-support", version: "0.1.0" },
  {
    instructions:
      "Tools for TwinFIT Support work, one module per domain (tools named <module>_<action>). Read the plugin skill of a module before using its tools: twinfit-support:images for exercise frames. Writes to production need the product owner's explicit yes.",
  },
);

const ctx = createContext();
for (const toolkitModule of MODULES) toolkitModule.register(server, ctx);

await server.connect(new StdioServerTransport());
