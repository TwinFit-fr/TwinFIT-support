// Lists every GraphQL operation the plugin sends (src/graphql/operations.ts) in
// graphql-manifest/plugin-current.json, the shared format the backend reads to build the Hasura
// allow-list (same as Support's graphql-manifest/support-current.json).
//
//   node scripts/graphql-manifest.ts           write the manifest
//   node scripts/graphql-manifest.ts --check   fail if the manifest is out of date or a document is invalid
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, type DocumentNode } from "graphql";
import { OPERATIONS } from "../src/graphql/operations.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "graphql-manifest", "plugin-current.json");

/** The manifest text, or the problems that keep the documents out of it. */
export function buildManifest(operations: readonly { name: string; query: string }[]): {
  text: string;
  problems: string[];
} {
  const problems: string[] = [];
  const byName = new Map<string, string>();
  for (const { name, query } of operations) {
    let ast: DocumentNode;
    try {
      ast = parse(query);
    } catch (error) {
      problems.push(`${name}: invalid GraphQL (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    const [definition] = ast.definitions;
    if (ast.definitions.length !== 1 || definition.kind !== "OperationDefinition") {
      problems.push(`${name}: a document must be exactly one operation (no fragments, no extra operations)`);
      continue;
    }
    if (definition.operation === "subscription") {
      problems.push(`${name}: subscriptions are not part of the manifest`);
      continue;
    }
    if (definition.name?.value !== name) {
      problems.push(`${name}: the document's operation is named ${definition.name?.value ?? "(anonymous)"}`);
      continue;
    }
    if (!/^Plugin[A-Z]/.test(name)) {
      problems.push(`${name}: operation names start with "Plugin" (names are unique across clients)`);
      continue;
    }
    if (byName.has(name)) {
      problems.push(`${name}: defined twice`);
      continue;
    }
    byName.set(name, query);
  }
  const sorted = [...byName.entries()]
    .map(([name, query]) => ({ name, query }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const text = `${JSON.stringify({ client: "plugin", version: "current", operations: sorted }, null, 2)}\n`;
  return { text, problems };
}

function main() {
  const { text, problems } = buildManifest(OPERATIONS);
  if (problems.length) {
    console.error(`GraphQL manifest: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  const count = OPERATIONS.length;
  const shown = relative(root, manifestPath);
  if (process.argv.includes("--check")) {
    const current = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8").replace(/\r\n/g, "\n") : "";
    if (current !== text) {
      console.error(`${shown} is out of date: a GraphQL operation changed. Run npm run graphql-manifest and commit it.`);
      process.exit(1);
    }
    console.log(`GraphQL manifest up to date (${count} operations).`);
  } else {
    mkdirSync(dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, text);
    console.log(`Wrote ${shown} (${count} operations).`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
