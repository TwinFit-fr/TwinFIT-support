import { z } from "zod";

/**
 * Personal access tokens of the ML service account (TwinFIT-backend API_FUNCTIONS_CONTRACT,
 * `admin-ml-token-create` / `-list` / `-revoke`; DATABASE_CONTRACT §13.9.2). Admin only: the
 * Functions answer 403 to staff. The token itself is returned once, by create, and never again.
 */

/** `note`: what the token is for, at most 200 characters. */
export const ML_TOKEN_NOTE_MAX = 200;
/** `expiresAt` must be at least 5 minutes ahead… */
export const ML_TOKEN_MIN_LIFETIME_MS = 5 * 60 * 1000;
/** …and at most 365 days ahead. */
export const ML_TOKEN_MAX_LIFETIME_DAYS = 365;

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_LIFETIME_MS = ML_TOKEN_MAX_LIFETIME_DAYS * DAY_MS;
/**
 * Room under the 365-day limit: the Function checks it against its own clock, a moment after
 * the expiry was computed (and the browser's clock may run ahead of it).
 */
const LIMIT_SLACK_MS = 60 * 1000;
const LATEST_LIFETIME_MS = MAX_LIFETIME_MS - LIMIT_SLACK_MS;

/** Lifetimes offered by the create form, in days. */
export const ML_TOKEN_EXPIRY_PRESETS = [7, 30, 90, 180, 365] as const;
export const ML_TOKEN_DEFAULT_EXPIRY_DAYS = 90;
/** A token that expires within this many days is flagged. */
export const ML_TOKEN_EXPIRING_SOON_DAYS = 7;

export type MlToken = {
  id: string;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  note: string | null;
  /** Id of the admin who created it. */
  createdBy: string | null;
};

export type MlTokenListResponse = {
  success: true;
  serviceAccount: { id: string; exists: boolean; disabled: boolean };
  tokens: MlToken[];
};

export type MlTokenCreateResponse = {
  success: true;
  serviceAccountId: string;
  /** Shown once: only its hash is stored. */
  personalAccessToken: string;
  token: MlToken;
};

export type MlTokenRevokeResponse = {
  success: true;
  id: string;
  revoked: boolean;
  sessionsEnded: number;
};

/** The reason `expiresAt` is out of the Function's range, or null when it is accepted. */
export function expiryError(expiresAt: string, now: number = Date.now()): string | null {
  const millis = Date.parse(expiresAt);
  if (Number.isNaN(millis)) return "Choose an expiry date.";
  if (millis < now + ML_TOKEN_MIN_LIFETIME_MS) return "The expiry must be at least 5 minutes from now.";
  if (millis > now + MAX_LIFETIME_MS) {
    return `The expiry must be at most ${ML_TOKEN_MAX_LIFETIME_DAYS} days from now.`;
  }
  return null;
}

/** `expiresAt` for a lifetime of `days` from `now`, kept a minute under the 365-day limit. */
export function expiresAtInDays(days: number, now: number = Date.now()): string {
  return new Date(Math.min(now + days * DAY_MS, now + LATEST_LIFETIME_MS)).toISOString();
}

/**
 * `expiresAt` for a date picked in the form (`YYYY-MM-DD`, local time): the end of that day, but
 * never past the 365-day limit, so the last day offered by the picker is accepted. Null when the
 * text is not a date.
 */
export function expiresAtOnDate(date: string, now: number = Date.now()): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const endOfDay = new Date(y, m - 1, d, 23, 59, 0, 0);
  if (endOfDay.getFullYear() !== y || endOfDay.getMonth() !== m - 1 || endOfDay.getDate() !== d) return null;
  return new Date(Math.min(endOfDay.getTime(), now + LATEST_LIFETIME_MS)).toISOString();
}

/** A local date as the date picker takes it (`YYYY-MM-DD`). */
export function localDateInput(millis: number): string {
  const date = new Date(millis);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** First and last day the date picker offers. */
export function expiryDateBounds(now: number = Date.now()): { min: string; max: string } {
  return { min: localDateInput(now), max: localDateInput(now + LATEST_LIFETIME_MS) };
}

export type MlTokenStatus = "active" | "expiring" | "expired";

export function mlTokenStatus(token: Pick<MlToken, "expiresAt" | "expired">, now: number = Date.now()): MlTokenStatus {
  const expiresAt = Date.parse(token.expiresAt);
  if (token.expired || expiresAt <= now) return "expired";
  if (expiresAt - now <= ML_TOKEN_EXPIRING_SOON_DAYS * DAY_MS) return "expiring";
  return "active";
}

/**
 * Body of `POST /api/lab/ml-tokens`: a lifetime in `days` (the presets), or an `expiresAt` (a
 * picked date, whose end of day only the browser knows). The route turns it into the
 * `expiresAt` of `admin-ml-token-create` with {@link resolveExpiresAt}.
 */
export const createMlTokenSchema = z
  .object({
    days: z
      .int({ error: "days must be a whole number" })
      .min(1, "days must be at least 1")
      .max(ML_TOKEN_MAX_LIFETIME_DAYS, `days must be at most ${ML_TOKEN_MAX_LIFETIME_DAYS}`)
      .optional(),
    expiresAt: z.iso.datetime({ offset: true, error: "expiresAt must be an ISO timestamp" }).optional(),
    note: z
      .string({ error: "note must be text" })
      .trim()
      .max(ML_TOKEN_NOTE_MAX, `note must be at most ${ML_TOKEN_NOTE_MAX} characters`)
      .optional(),
  })
  .refine((body) => (body.days === undefined) !== (body.expiresAt === undefined), {
    error: "Send either days or expiresAt",
  });

export type CreateMlTokenBody = z.output<typeof createMlTokenSchema>;

/**
 * The `expiresAt` sent to the Function, on the server's clock: `days` counts from `now`; an
 * `expiresAt` from the browser is kept a minute under the limit, so a browser clock that runs
 * ahead cannot push the last day offered past it. Too early stays too early: the Function refuses.
 */
export function resolveExpiresAt(body: Pick<CreateMlTokenBody, "days" | "expiresAt">, now: number = Date.now()): string {
  if (body.days !== undefined) return expiresAtInDays(body.days, now);
  const millis = Date.parse(body.expiresAt ?? "");
  // createMlTokenSchema requires one of the two; this keeps a caller that skips it from a RangeError.
  if (!Number.isFinite(millis)) throw new Error("expiresAt or days is required");
  return new Date(Math.min(millis, now + LATEST_LIFETIME_MS)).toISOString();
}

/** Id of a token to revoke (`token.id` of create / list). */
export const mlTokenIdSchema = z.guid({ error: "id must be a token UUID" });

function backendError(body: unknown): { error: string | null; code: string | null; fromBackend: boolean } {
  if (!body || typeof body !== "object") return { error: null, code: null, fromBackend: false };
  const record = body as { success?: unknown; error?: unknown; code?: unknown };
  const error = typeof record.error === "string" && record.error.trim() ? record.error.trim() : null;
  const code = typeof record.code === "string" ? record.code : null;
  return { error, code, fromBackend: record.success === false };
}

/**
 * Admin words for a failed `admin-ml-token-*` call. The backend answers its errors with
 * `{ success: false, error, code? }` (`code`: `ml_token_not_found`, `ml_service_account_conflict`);
 * a 404 without that shape means the Function itself is missing (backend older than 2.12.0).
 */
export function mlTokenErrorMessage(
  action: "create" | "list" | "revoke",
  status: number,
  body: unknown,
): string {
  const { error, code, fromBackend } = backendError(body);
  switch (status) {
    case 400:
      return `The backend refused the request${error ? `: ${error}` : "."}`;
    case 401:
      return "Your session has expired. Sign in again.";
    case 403:
      return "Only an admin can manage ML access tokens. Your session has no admin role.";
    case 404:
      if (code === "ml_token_not_found") {
        return "The ML service account has no token with this id (already revoked?). The list has been reloaded.";
      }
      if (!fromBackend) {
        return "ML access tokens are not available on this backend yet (it needs backend 2.12.0).";
      }
      return `Not found${error ? `: ${error}` : "."}`;
    case 409:
      if (code === "ml_service_account_conflict") {
        return (
          "The ML service account id or its email is taken by an account that can sign in otherwise, " +
          "so no token was created. Fix it from the backend (DATABASE_CONTRACT §13.9.2)."
        );
      }
      return `Conflict${error ? `: ${error}` : ""}`;
    default: {
      const verb = action === "create" ? "Creating the token" : action === "revoke" ? "Revoking the token" : "Loading the tokens";
      return `${verb} failed (${status})${error ? `: ${error}` : ""}`;
    }
  }
}
