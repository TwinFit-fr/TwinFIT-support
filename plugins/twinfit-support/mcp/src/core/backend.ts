import type { Operation } from "../graphql/operations.ts";
import { hasuraRole } from "./jwt.ts";
import { nhostServiceUrl } from "./nhost-auth.ts";

/** What the backend client needs from a session: a staff access token, and to drop it after a 401. */
export type TokenSource = { token(): Promise<string>; invalidate(): void };

/** An error from Hasura or Storage, already in words an agent can act on. */
export class BackendError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type BackendUrls = {
  /** Hasura GraphQL endpoint. */
  graphqlUrl: string;
  /** Nhost Storage base, without a trailing slash (`…/v1`). */
  storageUrl: string;
};

/** The project's Hasura and Storage URLs (`https://<subdomain>.<service>.<region>.nhost.run/v1`). */
export function backendUrls(subdomain: string, region: string, port = ""): BackendUrls {
  return {
    graphqlUrl: `${nhostServiceUrl("hasura", subdomain, region, port)}/graphql`,
    storageUrl: nhostServiceUrl("storage", subdomain, region, port),
  };
}

type HasuraError = {
  message?: string;
  extensions?: { code?: string; internal?: { error?: { message?: string }; message?: string } };
};

/**
 * Hasura wraps Postgres RAISE as "database query error"; the useful text (trigger and constraint
 * messages) is at extensions.internal.error.message (as Support's `unwrapHasuraError`).
 */
export function hasuraErrorMessage(errors: HasuraError[]): string {
  const messages = errors
    .map((e) => (e.extensions?.internal?.error?.message ?? e.extensions?.internal?.message)?.trim() || e.message?.trim())
    .filter(Boolean);
  const text = messages.length ? messages.join("; ") : "GraphQL request failed";
  if (errors.some((e) => /allow[- ]?list/i.test(e.message ?? ""))) {
    return `${text} (the backend's allow-list does not list this plugin operation yet: the backend release that registers graphql-manifest/plugin-current.json must be deployed)`;
  }
  return text;
}

/** Hasura answers an expired or revoked JWT with HTTP 200 and this error code. */
function isJwtError(errors: HasuraError[] | undefined): boolean {
  return (errors ?? []).some((e) => e.extensions?.code === "invalid-jwt" || /JWTExpired/i.test(e.message ?? ""));
}

/**
 * The plugin's only way to the data: Hasura GraphQL and Nhost Storage, as the staff member who
 * logged in. Every request carries the access token and `x-hasura-role` (admin when the account has
 * it, else staff). After an auth failure the token is renewed and the request sent once more.
 */
export class BackendClient {
  private readonly urls: BackendUrls;
  private readonly session: TokenSource;
  private readonly fetchImpl: typeof fetch;

  constructor(urls: BackendUrls, session: TokenSource, fetchImpl: typeof fetch = fetch) {
    this.urls = urls;
    this.session = session;
    this.fetchImpl = fetchImpl;
  }

  private async send(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.session.token();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    headers.set("x-hasura-role", hasuraRole(token));
    return this.fetchImpl(url, { ...init, headers });
  }

  /** Runs one of the plugin's operations (`src/graphql/operations.ts`) and returns its data. */
  async graphql<TData, TVariables extends Record<string, unknown> | undefined>(
    op: Operation<TData, TVariables>,
    ...[variables]: TVariables extends undefined ? [] : [TVariables]
  ): Promise<TData> {
    const body = JSON.stringify({ operationName: op.name, query: op.query, variables: variables ?? {} });
    for (let attempt = 0; ; attempt++) {
      const res = await this.send(this.urls.graphqlUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      const json = (await res.json().catch(() => null)) as { data?: TData; errors?: HasuraError[] } | null;
      if ((res.status === 401 || isJwtError(json?.errors)) && attempt === 0) {
        this.session.invalidate();
        continue;
      }
      if (json?.errors?.length) throw new BackendError(res.status, `${op.name}: ${hasuraErrorMessage(json.errors)}`);
      if (!res.ok) throw new BackendError(res.status, `${op.name}: HTTP ${res.status}`);
      if (!json?.data) throw new BackendError(res.status, `${op.name}: no data in the response`);
      return json.data;
    }
  }

  /** The Storage URL of a file, with optional image transformation parameters (`w`, `q`…). */
  fileUrl(fileId: string, query?: Record<string, string | number>): string {
    const url = new URL(`${this.urls.storageUrl}/files/${encodeURIComponent(fileId)}`);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, String(value));
    return url.toString();
  }

  /** Downloads a Storage file (resized by Storage when `query` has `w` / `q`). */
  async file(fileId: string, query?: Record<string, string | number>): Promise<{ bytes: Buffer; mimeType: string }> {
    const url = this.fileUrl(fileId, query);
    for (let attempt = 0; ; attempt++) {
      const res = await this.send(url);
      if (res.status === 401 && attempt === 0) {
        this.session.invalidate();
        continue;
      }
      if (!res.ok) {
        const detail = (await res.text().catch(() => "")).trim().slice(0, 200);
        throw new BackendError(res.status, `Storage file ${fileId}: HTTP ${res.status}${detail ? ` ${detail}` : ""}`);
      }
      return {
        bytes: Buffer.from(await res.arrayBuffer()),
        mimeType: res.headers.get("content-type")?.split(";")[0] || "application/octet-stream",
      };
    }
  }
}
