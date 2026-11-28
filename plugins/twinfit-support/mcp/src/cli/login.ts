// twinfit-support login: run it yourself in a terminal. It asks for the Nhost project and a staff
// token (pasted, or created with the code sent to your email) and saves them in
// ~/.config/twinfit-support/.env (folder 700, file 600). Nothing about the project lives in the
// repo, and nothing secret is printed.
//
//   node <plugin>/mcp/dist/login.mjs [--days 90]
//
// TWINFIT_SUPPORT_ENV_FILE chooses another file.
import { envFilePath, readEnvFile, writeEnvValues } from "../core/config.ts";
import {
  authBaseUrl,
  createPersonalAccessToken,
  isStaff,
  sendEmailCode,
  signInWithToken,
  verifyEmailCode,
} from "../core/nhost-auth.ts";
import { ask, askChecked, askHidden, checkRegion, checkSubdomain } from "./inputs.ts";

function daysOption(argv: string[]): number {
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
    const expiresAt = new Date(Date.now() + days * 86_400_000);
    token = await createPersonalAccessToken(base, session, expiresAt);
    until = `, token valid until ${expiresAt.toISOString().slice(0, 10)}`;
  }

  writeEnvValues(path, { NHOST_SUBDOMAIN: subdomain, NHOST_REGION: region, TWINFIT_STAFF_PAT: token });
  console.log(`Saved to ${path}${until}. The plugin uses it on its next call.`);
}

main().catch((error: unknown) => {
  console.error(`Login failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
