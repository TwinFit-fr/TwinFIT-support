import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** What the server needs to reach Support as a staff member. */
export type Config = {
  /** Support base URL, without a trailing slash (production or a local `next dev`). */
  supportUrl: string;
  nhostSubdomain: string;
  nhostRegion: string;
  /** Nhost personal access token of a staff (or admin) account. Never logged. */
  staffPat: string;
};

export const DEFAULT_SUPPORT_URL = "https://twinfit-support.vercel.app";

/** `KEY=value` lines; `#` comments and blank lines skipped; surrounding quotes removed. */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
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

/** The env file: TWINFIT_SUPPORT_ENV_FILE, else ~/.config/twinfit-support/.env. */
export function envFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return env.TWINFIT_SUPPORT_ENV_FILE || join(homedir(), ".config", "twinfit-support", ".env");
}

/**
 * Reads the configuration from the environment, then from the env file. Throws one error that
 * names every missing variable, so a tool call says what to set up.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const path = envFilePath(env);
  const file = existsSync(path) ? parseEnvFile(readFileSync(path, "utf8")) : {};
  const get = (key: string) => env[key] || file[key] || "";

  const config: Config = {
    supportUrl: (get("TWINFIT_SUPPORT_URL") || DEFAULT_SUPPORT_URL).replace(/\/+$/, ""),
    nhostSubdomain: get("NHOST_SUBDOMAIN"),
    nhostRegion: get("NHOST_REGION"),
    staffPat: get("TWINFIT_STAFF_PAT"),
  };
  const missing = [
    ["NHOST_SUBDOMAIN", config.nhostSubdomain],
    ["NHOST_REGION", config.nhostRegion],
    ["TWINFIT_STAFF_PAT", config.staffPat],
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length) {
    throw new Error(
      `twinfit-support is not configured: set ${missing.join(", ")} in the environment or in ${path}.`,
    );
  }
  return config;
}
