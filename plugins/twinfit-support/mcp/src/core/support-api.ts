import type { StaffSession } from "./auth.ts";

/** An error the Support API returned, with its status and message. */
export class SupportApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Query = Record<string, string | number | boolean | undefined>;

/**
 * Client of the Support web app's own API (`/api/...`), called as a staff member. Going through
 * Support keeps its checks, its GraphQL documents (production runs with the allow-list on) and its
 * error messages in one place.
 */
export class SupportApi {
  private readonly baseUrl: string;
  private readonly session: StaffSession;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, session: StaffSession, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl;
    this.session = session;
    this.fetchImpl = fetchImpl;
  }

  get<T>(path: string, query?: Query): Promise<T> {
    return this.request<T>("GET", path, query);
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>("POST", path, undefined, body);
  }

  patch<T>(path: string, body: unknown, query?: Query): Promise<T> {
    return this.request<T>("PATCH", path, query, body);
  }

  url(path: string, query?: Query): string {
    const url = new URL(path, `${this.baseUrl}/`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  private async request<T>(method: string, path: string, query?: Query, body?: unknown): Promise<T> {
    // One retry with a fresh token: the cached one may have been revoked or expired early.
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.session.token();
      const res = await this.fetchImpl(this.url(path, query), {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.status === 401 && attempt === 0) {
        this.session.invalidate();
        continue;
      }
      const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
      if (!res.ok) {
        const error = data?.error;
        const message =
          typeof error === "string" ? error : error ? JSON.stringify(error) : `HTTP ${res.status}`;
        throw new SupportApiError(res.status, `${method} ${path}: ${message}`);
      }
      return data as T;
    }
    throw new SupportApiError(401, `${method} ${path}: Unauthorized`);
  }
}
