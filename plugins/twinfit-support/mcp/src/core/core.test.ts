import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { StaffSession } from "./auth.ts";
import { loadConfig, parseEnvFile, writeEnvValues, type Config } from "./config.ts";
import { checkRegion, checkSubdomain, withFallback } from "../cli/inputs.ts";
import {
  authBaseUrl,
  createPersonalAccessToken,
  isStaff,
  sendEmailCode,
  signInWithToken,
  verifyEmailCode,
} from "./nhost-auth.ts";

const config: Config = {
  nhostSubdomain: "sub",
  nhostRegion: "eu-central-1",
  staffPat: "pat-123",
  nhostPort: "",
};

const NO_FILE = { TWINFIT_SUPPORT_ENV_FILE: "/nonexistent/.env" };

test("parseEnvFile reads KEY=value lines, skips comments and strips quotes", () => {
  assert.deepEqual(parseEnvFile("# c\nA=1\n\nB = \"two words\"\nC='x'\nbad line\n"), {
    A: "1",
    B: "two words",
    C: "x",
  });
});

test("loadConfig names what is missing and how to log in, with the command when given", () => {
  assert.throws(
    () => loadConfig(NO_FILE),
    /missing NHOST_SUBDOMAIN, NHOST_REGION, TWINFIT_STAFF_PAT.*README, First use/,
  );
  assert.throws(
    () => loadConfig({ ...NO_FILE, NHOST_SUBDOMAIN: "s", NHOST_REGION: "r" }, 'node "/p/dist/login.mjs"'),
    (error: Error) =>
      error.message.includes("missing TWINFIT_STAFF_PAT") &&
      error.message.includes('node "/p/dist/login.mjs"') &&
      error.message.includes("own terminal"),
  );
});

test("loadConfig reads only the Nhost project and the staff token", () => {
  const env = { ...NO_FILE, TWINFIT_STAFF_PAT: "p", NHOST_SUBDOMAIN: "test", NHOST_REGION: "r" };
  assert.deepEqual(loadConfig(env), { nhostSubdomain: "test", nhostRegion: "r", staffPat: "p", nhostPort: "" });
  assert.equal(loadConfig({ ...env, TWINFIT_NHOST_PORT: "8443" }).nhostPort, "8443");
  assert.throws(() => loadConfig({ ...env, TWINFIT_NHOST_PORT: "https://x" }), /TWINFIT_NHOST_PORT must be a port number/);
});

test("a local stack on another port: every service URL carries it", async () => {
  const calls: string[] = [];
  const fakeFetch = (async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify({ session: { accessToken: "t", accessTokenExpiresIn: 900 } }));
  }) as typeof fetch;
  await new StaffSession({ ...config, nhostSubdomain: "local", nhostRegion: "local", nhostPort: "8443" }, fakeFetch).token();
  assert.equal(calls[0], "https://local.auth.local.nhost.run:8443/v1/signin/pat");
});

test("login inputs: subdomain and region checks, empty answer keeps the current value", () => {
  assert.equal(checkSubdomain("abcd1234efgh"), null);
  assert.notEqual(checkSubdomain("Has-Caps"), null);
  assert.notEqual(checkSubdomain(""), null);
  assert.equal(checkRegion("eu-central-1"), null);
  assert.notEqual(checkRegion("europe"), null);
  assert.equal(withFallback("  ", "kept"), "kept");
  assert.equal(withFallback(" new ", "kept"), "new");
  assert.equal(withFallback("", undefined), "");
});

test("loadConfig reads the env file when the environment does not set a value", () => {
  const dir = mkdtempSync(join(tmpdir(), "tws-"));
  const path = join(dir, ".env");
  writeFileSync(path, "TWINFIT_STAFF_PAT=from-file\nNHOST_SUBDOMAIN=filesub\nNHOST_REGION=eu-central-1\n");
  const c = loadConfig({ TWINFIT_SUPPORT_ENV_FILE: path });
  assert.equal(c.staffPat, "from-file");
  assert.equal(c.nhostSubdomain, "filesub");
});

test("writeEnvValues creates the folder (700) and file (600), replaces keys and keeps other lines", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "tws-")), "twinfit-support");
  const path = join(dir, ".env");
  writeEnvValues(path, { TWINFIT_STAFF_PAT: "one" });
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(statSync(path).mode & 0o777, 0o600);

  writeFileSync(path, "# mine\nOTHER=kept\nTWINFIT_STAFF_PAT=one\n", { mode: 0o644 });
  writeEnvValues(path, { TWINFIT_STAFF_PAT: "two", NHOST_REGION: "eu-central-1" });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(
    readFileSync(path, "utf8"),
    "# mine\nOTHER=kept\nTWINFIT_STAFF_PAT=two\nNHOST_REGION=eu-central-1\n",
  );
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

test("StaffSession names Nhost's error when the token is malformed or expired", async () => {
  for (const [body, expected] of [
    [{ error: "schema-validation-error", reason: "string doesn't match" }, /schema-validation-error/],
    [{ error: "invalid-pat", message: "Invalid or expired personal access token", status: 401 }, /Invalid or expired/],
  ] as const) {
    const fakeFetch = (async () => new Response(JSON.stringify(body), { status: 400 })) as unknown as typeof fetch;
    await assert.rejects(new StaffSession(config, fakeFetch).token(), expected);
  }
});

test("login flow: email code, verify, staff check, personal access token", async () => {
  const base = authBaseUrl("sub", "eu-central-1");
  const seen: { path: string; body: unknown; auth: string | null }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    seen.push({ path, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
    if (path.endsWith("/signin/otp/email")) return new Response("{}");
    if (path.endsWith("/verify")) {
      return new Response(JSON.stringify({ session: { accessToken: "jwt", user: { roles: ["user", "staff"] } } }));
    }
    if (path.endsWith("/pat")) return new Response(JSON.stringify({ id: "x", personalAccessToken: "new-pat" }));
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  await sendEmailCode(base, "a@b.c", fakeFetch);
  const session = await verifyEmailCode(base, "a@b.c", "123456", fakeFetch);
  assert.equal(isStaff(session), true);
  const pat = await createPersonalAccessToken(base, session, new Date("2027-01-01T00:00:00Z"), fakeFetch);

  assert.equal(pat, "new-pat");
  assert.deepEqual(
    seen.map((s) => s.path),
    ["/v1/signin/otp/email", "/v1/signin/otp/email/verify", "/v1/pat"],
  );
  assert.deepEqual(seen[1].body, { email: "a@b.c", otp: "123456" });
  assert.equal(seen[2].auth, "Bearer jwt");
  assert.equal((seen[2].body as { expiresAt: string }).expiresAt, "2027-01-01T00:00:00.000Z");
  assert.equal(isStaff({ accessToken: "j", user: { roles: ["user"] } }), false);
});

test("a pasted token is checked by signing in with it", async () => {
  let body = "";
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    body = String(init.body);
    return new Response(JSON.stringify({ session: { accessToken: "jwt", user: { roles: ["admin"] } } }));
  }) as typeof fetch;
  const session = await signInWithToken(authBaseUrl("s", "r"), "pasted", fakeFetch);
  assert.equal(body, '{"personalAccessToken":"pasted"}');
  assert.equal(isStaff(session), true);
});

test("login flow surfaces Nhost's error message with the failing step", async () => {
  const fakeFetch = (async () =>
    new Response(JSON.stringify({ message: "Invalid or expired OTP" }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(
    verifyEmailCode(authBaseUrl("s", "r"), "a@b.c", "000000", fakeFetch),
    /\/signin\/otp\/email\/verify: Invalid or expired OTP/,
  );
});
