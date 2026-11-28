import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** What the server needs to reach the backend (Nhost) as a staff member. */
export type Config = {
  nhostSubdomain: string;
  nhostRegion: string;
  /**
   * HTTPS port of the Nhost services, empty for the default (443). Only a local Nhost stack started
   * on another port needs it (`TWINFIT_NHOST_PORT=8443` with `NHOST_SUBDOMAIN=local`, `NHOST_REGION=local`).
   */
  nhostPort: string;
  /** Nhost personal access token of a staff (or admin) account. Never logged. */
  staffPat: string;
};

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

/**
 * Sets `values` in the env file at `path`, keeping its other lines (comments included). Creates
 * the folder (mode 700) and the file (mode 600); an existing file is set back to 600.
 */
export function writeEnvValues(path: string, values: Record<string, string>): void {
  const lines = existsSync(path) ? readFileSync(path, "utf8").split(/\r?\n/) : [];
  const keys = Object.keys(values);
  const kept = lines.filter((line) => {
    const eq = line.indexOf("=");
    return line.trim() !== "" && !(eq > 0 && keys.includes(line.slice(0, eq).trim()));
  });
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const text = [...kept, ...keys.map((key) => `${key}=${values[key]}`)].join("\n") + "\n";
  writeFileSync(path, text, { mode: 0o600 });
  chmodSync(path, 0o600);
}

/** The env file: TWINFIT_SUPPORT_ENV_FILE, else ~/.config/twinfit-support/.env. */
export function envFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return env.TWINFIT_SUPPORT_ENV_FILE || join(homedir(), ".config", "twinfit-support", ".env");
}

/** The env file's values, or none when it does not exist. */
export function readEnvFile(path: string): Record<string, string> {
  return existsSync(path) ? parseEnvFile(readFileSync(path, "utf8")) : {};
}

/**
 * Reads the configuration from the environment, then from the env file. The Nhost project and the
 * staff token have no default (nothing about the project lives in the repo); when one is missing
 * the error says how to set them (`loginCommand`: the command that runs this plugin's login).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, loginCommand?: string): Config {
  const path = envFilePath(env);
  const file = readEnvFile(path);
  const get = (key: string) => env[key] || file[key] || "";
  const config: Config = {
    nhostSubdomain: get("NHOST_SUBDOMAIN"),
    nhostRegion: get("NHOST_REGION"),
    nhostPort: get("TWINFIT_NHOST_PORT"),
    staffPat: get("TWINFIT_STAFF_PAT"),
  };
  const missing = [
    ["NHOST_SUBDOMAIN", config.nhostSubdomain],
    ["NHOST_REGION", config.nhostRegion],
    ["TWINFIT_STAFF_PAT", config.staffPat],
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (config.nhostPort && !/^\d{1,5}$/.test(config.nhostPort)) {
    throw new Error(`TWINFIT_NHOST_PORT must be a port number (got ${JSON.stringify(config.nhostPort)}).`);
  }
  if (missing.length) {
    const how = loginCommand
      ? `Run the plugin's login once in your own terminal (not through Claude: it asks for the Nhost project and a staff token or the code sent to your email): ${loginCommand}`
      : "Run the plugin's login once in your own terminal (see the plugin README, First use).";
    throw new Error(`twinfit-support is not configured (missing ${missing.join(", ")} in ${path}). ${how}`);
  }
  return config;
}
