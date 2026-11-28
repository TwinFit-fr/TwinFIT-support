// Bundles the server (dist/server.mjs) and the login (dist/login.mjs), committed so the plugin runs
// with plain `node` (an installed plugin is a copy of this folder without node_modules).
// `node build.mjs --check` fails when a committed bundle is not the one the sources build.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { relative } from "node:path";

const check = process.argv.includes("--check");

const result = await build({
  entryPoints: { server: "src/server.ts", login: "src/cli/login.ts" },
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  write: !check,
  legalComments: "none",
  banner: {
    // Some CommonJS dependencies call require(); give the ESM bundles one.
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

if (check) {
  let stale = false;
  for (const file of result.outputFiles) {
    const path = relative(process.cwd(), file.path);
    let committed = "";
    try {
      committed = readFileSync(file.path, "utf8");
    } catch {
      /* missing bundle */
    }
    if (file.text !== committed) {
      console.error(`${path} is out of date: run npm run build in plugins/twinfit-support/mcp and commit it.`);
      stale = true;
    } else {
      console.log(`${path} is up to date.`);
    }
  }
  if (stale) process.exit(1);
}
