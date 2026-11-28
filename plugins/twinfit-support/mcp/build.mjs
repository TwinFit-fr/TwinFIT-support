// Bundles the server into one file, dist/server.mjs, committed so the plugin runs with plain `node`
// (an installed plugin is a copy of this folder without node_modules).
// `node build.mjs --check` fails when the committed bundle is not the one the sources build.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const check = process.argv.includes("--check");
const outfile = "dist/server.mjs";

const result = await build({
  entryPoints: ["src/server.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outfile,
  write: !check,
  legalComments: "none",
  banner: {
    // Some CommonJS dependencies call require(); give the ESM bundle one.
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

if (check) {
  const built = result.outputFiles[0].text;
  let committed = "";
  try {
    committed = readFileSync(outfile, "utf8");
  } catch {
    /* missing bundle */
  }
  if (built !== committed) {
    console.error(`${outfile} is out of date: run npm run build in plugins/twinfit-support/mcp and commit it.`);
    process.exit(1);
  }
  console.log(`${outfile} is up to date.`);
}
