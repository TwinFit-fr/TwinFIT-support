import assert from "node:assert/strict";
import { test } from "node:test";
import { PluginImagesGetExercise, PluginImagesListStyles } from "../graphql/operations.ts";
import { BackendClient, backendUrls, type TokenSource } from "./backend.ts";
import { hasuraRole, jwtRoles } from "./jwt.ts";

/** An unsigned JWT with these Hasura allowed roles (the plugin never verifies it). */
function jwt(roles: unknown): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part({ "https://hasura.io/jwt/claims": { "x-hasura-allowed-roles": roles } })}.sig`;
}

/** Hands out the given tokens in turn; counts invalidations. */
function tokens(...list: string[]): TokenSource & { invalidated: number } {
  let i = 0;
  return {
    invalidated: 0,
    async token() {
      return list[Math.min(i, list.length - 1)];
    },
    invalidate() {
      this.invalidated++;
      i++;
    },
  };
}

type Call = { url: string; method: string; headers: Headers; body: unknown };

function fakeFetch(responses: (() => Response)[]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      headers: new Headers(init.headers),
      body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
    });
    const next = responses[calls.length - 1];
    if (!next) throw new Error(`unexpected request ${calls.length}`);
    return next();
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

const STAFF = jwt(["user", "me", "staff"]);
const URLS = backendUrls("sub", "eu-central-1");

test("backendUrls: Hasura GraphQL, Storage and Functions of the project", () => {
  assert.deepEqual(URLS, {
    graphqlUrl: "https://sub.hasura.eu-central-1.nhost.run/v1/graphql",
    storageUrl: "https://sub.storage.eu-central-1.nhost.run/v1",
    functionsUrl: "https://sub.functions.eu-central-1.nhost.run/v1",
  });
  assert.deepEqual(backendUrls("local", "local", "8443"), {
    graphqlUrl: "https://local.hasura.local.nhost.run:8443/v1/graphql",
    storageUrl: "https://local.storage.local.nhost.run:8443/v1",
    functionsUrl: "https://local.functions.local.nhost.run:8443/v1",
  });
});

test("hasuraRole: admin > staff, as Support's resolveSupportHasuraRole; neither is refused", () => {
  assert.equal(hasuraRole(STAFF), "staff");
  assert.equal(hasuraRole(jwt(["user", "staff", "admin"])), "admin");
  assert.equal(hasuraRole(jwt('["user","admin"]')), "admin");
  assert.equal(hasuraRole(jwt("user, staff")), "staff");
  assert.deepEqual(jwtRoles("not-a-jwt"), []);
  assert.throws(() => hasuraRole(jwt(["user"])), /no staff or admin role/);
});

test("graphql posts the named operation with the token and the staff role", async () => {
  const { fetch, calls } = fakeFetch([() => json({ data: { images_styles: [] } })]);
  const client = new BackendClient(URLS, tokens(STAFF), fetch);
  assert.deepEqual(await client.graphql(PluginImagesListStyles), { images_styles: [] });

  const [call] = calls;
  assert.equal(call.url, URLS.graphqlUrl);
  assert.equal(call.method, "POST");
  assert.equal(call.headers.get("authorization"), `Bearer ${STAFF}`);
  assert.equal(call.headers.get("x-hasura-role"), "staff");
  assert.equal(call.headers.get("content-type"), "application/json");
  assert.deepEqual(call.body, {
    operationName: "PluginImagesListStyles",
    query: PluginImagesListStyles.query,
    variables: {},
  });
});

test("graphql sends the variables, and the admin role for an admin account", async () => {
  const admin = jwt(["user", "staff", "admin"]);
  const { fetch, calls } = fakeFetch([
    () => json({ data: { images_exercise_options_by_pk: null, catalog_exercises: [], images_exercise_images: [] } }),
  ]);
  await new BackendClient(URLS, tokens(admin), fetch).graphql(PluginImagesGetExercise, { exoId: 18, styleId: "s" });
  assert.equal(calls[0].headers.get("x-hasura-role"), "admin");
  assert.deepEqual((calls[0].body as { variables: unknown }).variables, { exoId: 18, styleId: "s" });
});

test("graphql renews the token once after a 401 or an invalid-jwt error, then gives up", async () => {
  const renewed = jwt(["staff"]);
  for (const first of [
    () => json({ message: "unauthorized" }, 401),
    () => json({ errors: [{ message: "Could not verify JWT: JWTExpired", extensions: { code: "invalid-jwt" } }] }),
  ]) {
    const session = tokens(STAFF, renewed);
    const { fetch, calls } = fakeFetch([first, () => json({ data: { images_styles: [] } })]);
    await new BackendClient(URLS, session, fetch).graphql(PluginImagesListStyles);
    assert.equal(session.invalidated, 1);
    assert.equal(calls[1].headers.get("authorization"), `Bearer ${renewed}`);
  }

  const session = tokens(STAFF);
  const { fetch } = fakeFetch([
    () => json({ message: "unauthorized" }, 401),
    () => json({ message: "unauthorized" }, 401),
  ]);
  await assert.rejects(new BackendClient(URLS, session, fetch).graphql(PluginImagesListStyles), /PluginImagesListStyles: HTTP 401/);
  assert.equal(session.invalidated, 1);
});

test("graphql errors become readable tool errors", async () => {
  const run = (body: unknown, status = 200) => {
    const { fetch } = fakeFetch([() => json(body, status)]);
    return new BackendClient(URLS, tokens(STAFF), fetch).graphql(PluginImagesListStyles);
  };
  await assert.rejects(
    run({ errors: [{ message: "field 'images_styles' not found in type: 'query_root'", extensions: { code: "validation-failed" } }] }),
    { message: "PluginImagesListStyles: field 'images_styles' not found in type: 'query_root'" },
  );
  await assert.rejects(
    run({
      errors: [
        {
          message: "database query error",
          extensions: { internal: { error: { message: "Mid must be drawn on the active Start" } } },
        },
      ],
    }),
    { message: "PluginImagesListStyles: Mid must be drawn on the active Start" },
  );
  await assert.rejects(
    run({ errors: [{ message: "query is not in any of the allowlists", extensions: { code: "validation-failed" } }] }),
    /not in any of the allowlists \(the backend's allow-list does not list this plugin operation yet/,
  );
  await assert.rejects(run("oops", 502), { message: "PluginImagesListStyles: HTTP 502" });
});

test("file downloads from Storage with the token, the role and the resize parameters; 401 retried once", async () => {
  const session = tokens(STAFF, jwt(["staff"]));
  const { fetch, calls } = fakeFetch([
    () => new Response("expired", { status: 401 }),
    () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/webp; charset=binary" } }),
  ]);
  const client = new BackendClient(URLS, session, fetch);
  const file = await client.file("abc", { w: 384, q: 80 });
  assert.deepEqual([...file.bytes], [1, 2, 3]);
  assert.equal(file.mimeType, "image/webp");
  assert.equal(calls[1].url, "https://sub.storage.eu-central-1.nhost.run/v1/files/abc?w=384&q=80");
  assert.equal(calls[1].headers.get("x-hasura-role"), "staff");
  assert.equal(session.invalidated, 1);

  const denied = fakeFetch([() => new Response('{"error":"you are not authorized"}', { status: 403 })]);
  await assert.rejects(new BackendClient(URLS, tokens(STAFF), denied.fetch).file("abc"), /Storage file abc: HTTP 403 .*not authorized/);
});

test("callFunction posts JSON with the token, returns error statuses as they are, renews once after a 401", async () => {
  const session = tokens(STAFF, jwt(["staff"]));
  const { fetch, calls } = fakeFetch([
    () => json({ success: false, error: "Unauthorized" }, 401),
    () => new Response(JSON.stringify({ success: false, error: "busy", code: "openai_busy" }), { status: 503, headers: { "retry-after": "20" } }),
  ]);
  const res = await new BackendClient(URLS, session, fetch).callFunction("admin-image-draft", { prompt: "p" }, 5000);
  assert.deepEqual(res, { status: 503, body: { success: false, error: "busy", code: "openai_busy" }, retryAfter: "20" });
  assert.equal(calls[1].url, "https://sub.functions.eu-central-1.nhost.run/v1/admin-image-draft");
  assert.equal(calls[1].method, "POST");
  assert.deepEqual(calls[1].body, { prompt: "p" });
  assert.equal(session.invalidated, 1);

  const html = fakeFetch([() => new Response("<html>bad gateway</html>", { status: 502 })]);
  assert.deepEqual(await new BackendClient(URLS, tokens(STAFF), html.fetch).callFunction("x", {}, 5000), {
    status: 502,
    body: null,
    retryAfter: null,
  });

  const down = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  await assert.rejects(new BackendClient(URLS, tokens(STAFF), down).callFunction("x", {}, 5000), /Function x: could not reach the backend \(fetch failed\)/);
});

test("upload sends bucket-id, file[] and metadata[] to Storage and returns the file id", async () => {
  const seen: { url: string; form: FormData; role: string | null }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    seen.push({ url, form: init.body as FormData, role: new Headers(init.headers).get("x-hasura-role") });
    return json({ processedFiles: [{ id: "file-1" }] }, 201);
  }) as typeof fetch;
  const client = new BackendClient(URLS, tokens(STAFF), fetchImpl);
  assert.deepEqual(await client.upload("exercise-images", Buffer.from([1, 2]), { name: "a.png", mimeType: "image/png" }), { id: "file-1" });
  const [{ url, form, role }] = seen;
  assert.equal(url, "https://sub.storage.eu-central-1.nhost.run/v1/files");
  assert.equal(role, "staff");
  assert.equal(form.get("bucket-id"), "exercise-images");
  const file = form.get("file[]") as File;
  assert.equal(file.name, "a.png");
  assert.equal(file.type, "image/png");
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [1, 2]);
  assert.deepEqual(JSON.parse(await (form.get("metadata[]") as Blob).text()), { name: "a.png" });

  const refused = fakeFetch([() => json({ error: { message: "bucket not allowed" } }, 403)]);
  await assert.rejects(
    new BackendClient(URLS, tokens(STAFF), refused.fetch).upload("exercise-images", Buffer.from([1]), { name: "a.png", mimeType: "image/png" }),
    /Storage upload of a.png: HTTP 403 bucket not allowed/,
  );
});
