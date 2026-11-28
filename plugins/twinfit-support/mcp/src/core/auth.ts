import type { Config } from "./config.ts";
import { authBaseUrl } from "./nhost-auth.ts";

/** Renew this long before the access token expires. */
const RENEW_MARGIN_MS = 60_000;

type SignInResponse = {
  session?: { accessToken?: string; accessTokenExpiresIn?: number } | null;
  error?: { message?: string } | string | null;
  message?: string;
};

/**
 * A staff session from a personal access token: exchanges it for a short-lived access token
 * (Nhost Auth `POST /v1/signin/pat`) and keeps it until shortly before it expires.
 */
export class StaffSession {
  private accessToken: string | null = null;
  private expiresAt = 0;
  private pending: Promise<string> | null = null;
  private readonly config: Config;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(config: Config, fetchImpl: typeof fetch = fetch, now: () => number = Date.now) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.now = now;
  }

  authUrl(): string {
    return authBaseUrl(this.config.nhostSubdomain, this.config.nhostRegion, this.config.nhostPort);
  }

  /** A valid access token, signing in again when the cached one is about to expire. */
  async token(): Promise<string> {
    if (this.accessToken && this.now() < this.expiresAt - RENEW_MARGIN_MS) return this.accessToken;
    this.pending ??= this.signIn().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /** Forget the cached token (after a 401). */
  invalidate(): void {
    this.accessToken = null;
    this.expiresAt = 0;
  }

  private async signIn(): Promise<string> {
    const res = await this.fetchImpl(`${this.authUrl()}/signin/pat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ personalAccessToken: this.config.staffPat }),
    });
    const body = (await res.json().catch(() => ({}))) as SignInResponse;
    const token = body.session?.accessToken;
    if (!res.ok || !token) {
      const error = typeof body.error === "string" ? body.error : body.error?.message;
      const reason = body.message || error || `HTTP ${res.status}`;
      throw new Error(`Staff sign-in with the personal access token failed: ${reason}`);
    }
    this.accessToken = token;
    this.expiresAt = this.now() + (body.session?.accessTokenExpiresIn ?? 900) * 1000;
    return token;
  }
}
