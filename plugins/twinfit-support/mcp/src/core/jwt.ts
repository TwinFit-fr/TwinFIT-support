/**
 * Unverified reads of the staff access token's Hasura claims (the backend verifies it). Mirrors
 * Support's `src/lib/nhost/jwt.ts`: Hasura and Storage use the JWT's default role (user) unless
 * the request names one, so every request names the account's Support role.
 */
const HASURA_CLAIMS = "https://hasura.io/jwt/claims";

function jwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** `x-hasura-allowed-roles` of the token (array, JSON array or comma list). */
export function jwtRoles(token: string): string[] {
  const claims = jwtPayload(token)?.[HASURA_CLAIMS] as Record<string, unknown> | undefined;
  const raw = claims?.["x-hasura-allowed-roles"];
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== "string") return [];
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      /* fall through to the comma list */
    }
  }
  return raw
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
}

/**
 * The `x-hasura-role` to send: admin when the account has it (admin > staff, as in Support's
 * `resolveSupportHasuraRole`), else staff. Throws when the account has neither.
 */
export function hasuraRole(token: string): "admin" | "staff" {
  const roles = jwtRoles(token);
  if (roles.includes("admin")) return "admin";
  if (roles.includes("staff")) return "staff";
  throw new Error("The staff token's account has no staff or admin role.");
}

/** `x-hasura-user-id` of the token, or null. */
export function jwtUserId(token: string): string | null {
  const claims = jwtPayload(token)?.[HASURA_CLAIMS] as Record<string, unknown> | undefined;
  const id = claims?.["x-hasura-user-id"];
  return typeof id === "string" && id ? id : null;
}
