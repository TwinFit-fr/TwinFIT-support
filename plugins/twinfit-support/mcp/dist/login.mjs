import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);

// src/core/config.ts
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
function parseEnvFile(text) {
  const values = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}
function writeEnvValues(path, values) {
  const lines = existsSync(path) ? readFileSync(path, "utf8").split(/\r?\n/) : [];
  const keys = Object.keys(values);
  const kept = lines.filter((line) => {
    const eq = line.indexOf("=");
    return line.trim() !== "" && !(eq > 0 && keys.includes(line.slice(0, eq).trim()));
  });
  mkdirSync(dirname(path), { recursive: true, mode: 448 });
  const text = [...kept, ...keys.map((key) => `${key}=${values[key]}`)].join("\n") + "\n";
  writeFileSync(path, text, { mode: 384 });
  chmodSync(path, 384);
}
function envFilePath(env = process.env) {
  return env.TWINFIT_SUPPORT_ENV_FILE || join(homedir(), ".config", "twinfit-support", ".env");
}
function readEnvFile(path) {
  return existsSync(path) ? parseEnvFile(readFileSync(path, "utf8")) : {};
}

// src/core/nhost-auth.ts
function nhostServiceUrl(service, subdomain, region, port = "") {
  return `https://${subdomain}.${service}.${region}.nhost.run${port ? `:${port}` : ""}/v1`;
}
function authBaseUrl(subdomain, region, port = "") {
  return nhostServiceUrl("auth", subdomain, region, port);
}
async function post(fetchImpl, url, body, accessToken) {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const path = new URL(url).pathname.replace(/^\/v1/, "");
    throw new Error(`${path}: ${data.message || data.error || `HTTP ${res.status}`}`);
  }
  return data;
}
async function sendEmailCode(base, email, fetchImpl = fetch) {
  await post(fetchImpl, `${base}/signin/otp/email`, { email });
}
async function verifyEmailCode(base, email, otp, fetchImpl = fetch) {
  const { session } = await post(fetchImpl, `${base}/signin/otp/email/verify`, {
    email,
    otp
  });
  if (!session?.accessToken) throw new Error("/signin/otp/email/verify: no session returned");
  return session;
}
async function signInWithToken(base, personalAccessToken, fetchImpl = fetch) {
  const { session } = await post(fetchImpl, `${base}/signin/pat`, {
    personalAccessToken
  });
  if (!session?.accessToken) throw new Error("/signin/pat: no session returned");
  return session;
}
function isStaff(session) {
  const roles = session.user?.roles ?? [];
  return roles.includes("staff") || roles.includes("admin");
}
async function createPersonalAccessToken(base, session, expiresAt, fetchImpl = fetch) {
  const { personalAccessToken } = await post(
    fetchImpl,
    `${base}/pat`,
    { expiresAt: expiresAt.toISOString(), metadata: { name: "twinfit-support Claude Code plugin" } },
    session.accessToken
  );
  if (!personalAccessToken) throw new Error("/pat: no token returned");
  return personalAccessToken;
}

// src/cli/inputs.ts
import { createInterface } from "node:readline/promises";
function checkSubdomain(value) {
  return /^[a-z0-9]{8,40}$/.test(value) ? null : "a Nhost subdomain is 8 to 40 lower-case letters and digits";
}
function checkRegion(value) {
  return /^[a-z]{2}-[a-z]+-\d$/.test(value) ? null : "a Nhost region looks like eu-central-1";
}
function withFallback(answer, fallback) {
  return answer.trim() || fallback?.trim() || "";
}
async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let answered = false;
  const closed = new Promise(
    (_, reject) => rl.once("close", () => {
      if (!answered) reject(new Error("input ended before an answer"));
    })
  );
  try {
    const answer = await Promise.race([rl.question(question), closed]);
    answered = true;
    return answer;
  } finally {
    rl.close();
  }
}
async function askChecked(label, current, check) {
  for (; ; ) {
    const value = withFallback(await ask(current ? `${label} [${current}]: ` : `${label}: `), current);
    const problem = check(value);
    if (!problem) return value;
    console.log(`  ${problem}`);
  }
}
async function askHidden(question) {
  const stdin = process.stdin;
  if (!stdin.isTTY) return ask(question);
  process.stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\x7F" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

// src/cli/login.ts
function daysOption(argv) {
  const i = argv.indexOf("--days");
  const days = i >= 0 ? Number(argv[i + 1]) : 90;
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("--days takes a whole number from 1 to 365");
  return days;
}
async function main() {
  const days = daysOption(process.argv.slice(2));
  const path = envFilePath();
  const saved = readEnvFile(path);
  console.log("twinfit-support login. Press Enter to keep a value in brackets.");
  const subdomain = await askChecked("Nhost subdomain", process.env.NHOST_SUBDOMAIN || saved.NHOST_SUBDOMAIN, checkSubdomain);
  const region = await askChecked("Nhost region", process.env.NHOST_REGION || saved.NHOST_REGION, checkRegion);
  const base = authBaseUrl(subdomain, region);
  let token = (await askHidden("Staff token (paste it, or press Enter to create one with your email): ")).trim();
  let until = "";
  if (token) {
    const session = await signInWithToken(base, token);
    if (!isStaff(session)) throw new Error("that token's account has no staff or admin role");
  } else {
    const email = (await ask("Staff email: ")).trim();
    await sendEmailCode(base, email);
    const code = (await ask("Code sent to your email: ")).trim();
    const session = await verifyEmailCode(base, email, code);
    if (!isStaff(session)) throw new Error("this account has no staff or admin role");
    const expiresAt = new Date(Date.now() + days * 864e5);
    token = await createPersonalAccessToken(base, session, expiresAt);
    until = `, token valid until ${expiresAt.toISOString().slice(0, 10)}`;
  }
  writeEnvValues(path, { NHOST_SUBDOMAIN: subdomain, NHOST_REGION: region, TWINFIT_STAFF_PAT: token });
  console.log(`Saved to ${path}${until}. The plugin uses it on its next call.`);
}
main().catch((error) => {
  console.error(`Login failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
