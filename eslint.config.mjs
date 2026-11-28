import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  // Committed bundle of the Claude Code plugin's MCP server (plugins/twinfit-support/mcp).
  globalIgnores(["plugins/*/mcp/dist/**"]),
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // `const { dropped: _x, ...rest } = obj` is how fields are left out of a copy.
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }],
    },
  },
]);

export default eslintConfig;
