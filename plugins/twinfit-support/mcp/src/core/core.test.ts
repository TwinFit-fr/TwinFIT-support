import assert from "node:assert/strict";
import { test } from "node:test";
import { StaffSession } from "./auth.ts";
import { loadConfig, parseEnvFile, type Config } from "./config.ts";

const config: Config = {
  supportUrl: "https://support.test",
  nhostSubdomain: "sub",
  nhostRegion: "eu-central-1",
  staffPat: "pat-123",
};

test("parseEnvFile reads KEY=value lines, skips comments and strips quotes", () => {
  assert.deepEqual(parseEnvFile("# c\nA=1\n\nB = \"two words\"\nC='x'\nbad line\n"), {
    A: "1",
    B: "two words",
    C: "x",
  });
});

test("loadConfig names every missing variable", () => {
  assert.throws(
    () => loadConfig({ TWINFIT_SUPPORT_ENV_FILE: "/nonexistent/.env" }),
    /NHOST_SUBDOMAIN, NHOST_REGION, TWINFIT_STAFF_PAT/,
  );
});

test("loadConfig defaults the Support URL and trims its trailing slash", () => {
  const env = { TWINFIT_SUPPORT_ENV_FILE: "/nonexistent/.env", NHOST_SUBDOMAIN: "s", NHOST_REGION: "r", TWINFIT_STAFF_PAT: "p" };
  assert.equal(loadConfig(env).supportUrl, "https://twinfit-support.vercel.app");
  assert.equal(loadConfig({ ...env, TWINFIT_SUPPORT_URL: "http://localhost:3000/" }).supportUrl, "http://localhost:3000");
});

test("StaffSession signs in once and reuses the token until shortly before it expires", async () => {
  let now = 0;
  const calls: string[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    calls.push(`${url} ${init.body}`);
    return new Response(JSON.stringify({ session: { accessToken: `t${calls.length}`, accessTokenExpiresIn: 900 } }));
  }) as typeof fetch;
  const session = new StaffSession(config, fakeFetch, () => now);

  assert.equal(await session.token(), "t1");
  assert.equal(calls[0], 'https://sub.auth.eu-central-1.nhost.run/v1/signin/pat {"personalAccessToken":"pat-123"}');
  now = 800_000;
  assert.equal(await session.token(), "t1");
  now = 850_000; // within the 60 s renewal margin
  assert.equal(await session.token(), "t2");
});

test("StaffSession reports a failed sign-in without the token", async () => {
  const fakeFetch = (async () =>
    new Response(JSON.stringify({ error: { message: "invalid-pat" } }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(new StaffSession(config, fakeFetch).token(), (error: Error) => {
    assert.match(error.message, /invalid-pat/);
    assert.doesNotMatch(error.message, /pat-123/);
    return true;
  });
});
