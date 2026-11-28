import assert from "node:assert/strict";
import { test } from "node:test";
import { buildManifest } from "../../scripts/graphql-manifest.ts";
import { OPERATIONS, PluginImagesListStyles } from "./operations.ts";

test("every plugin operation is a valid, uniquely named Plugin* operation in the manifest", () => {
  const { text, problems } = buildManifest(OPERATIONS);
  assert.deepEqual(problems, []);
  const manifest = JSON.parse(text) as { client: string; version: string; operations: { name: string; query: string }[] };
  assert.equal(manifest.client, "plugin");
  assert.equal(manifest.version, "current");
  assert.equal(manifest.operations.length, OPERATIONS.length);
  assert.deepEqual(manifest.operations.find((op) => op.name === "PluginImagesListStyles")?.query, PluginImagesListStyles.query);
  const names = manifest.operations.map((op) => op.name);
  assert.deepEqual(names, [...names].sort());
});

test("the manifest refuses invalid, misnamed, duplicate and multi-operation documents", () => {
  const { problems } = buildManifest([
    { name: "PluginBroken", query: "query PluginBroken { x(" },
    { name: "SupportThing", query: "query SupportThing { x }" },
    { name: "PluginTwice", query: "query PluginTwice { x }" },
    { name: "PluginTwice", query: "query PluginTwice { y }" },
    { name: "PluginTwo", query: "query PluginTwo { x } query PluginOther { y }" },
    { name: "PluginWatch", query: "subscription PluginWatch { x }" },
    { name: "PluginRenamed", query: "query PluginOtherName { x }" },
  ]);
  assert.equal(problems.length, 6);
  assert.match(problems.join("\n"), /PluginBroken: invalid GraphQL/);
  assert.match(problems.join("\n"), /SupportThing: operation names start with "Plugin"/);
  assert.match(problems.join("\n"), /PluginTwice: defined twice/);
  assert.match(problems.join("\n"), /PluginTwo: a document must be exactly one operation/);
  assert.match(problems.join("\n"), /PluginWatch: subscriptions/);
  assert.match(problems.join("\n"), /PluginRenamed: the document's operation is named PluginOtherName/);
});
