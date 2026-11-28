import type { Operation } from "../graphql/operations.ts";
import { hasuraRole, jwtUserId } from "./jwt.ts";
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
  /** Nhost Functions base, without a trailing slash (`…/v1`). */
  functionsUrl: string;
};

/** The project's Hasura, Storage and Functions URLs (`https://<subdomain>.<service>.<region>.nhost.run/v1`). */
export function backendUrls(subdomain: string, region: string, port = ""): BackendUrls {
  return {
    graphqlUrl: `${nhostServiceUrl("hasura", subdomain, region, port)}/graphql`,
    storageUrl: nhostServiceUrl("storage", subdomain, region, port),
    functionsUrl: nhostServiceUrl("functions", subdomain, region, port),
  };
}

/** What a Function answered: its HTTP status, its JSON body (null when not JSON) and `Retry-After`. */
export type FunctionResponse = { status: number; body: Record<string, unknown> | null; retryAfter: string | null };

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

  /**
   * Calls a Nhost Function (`POST <functions>/<name>`) with the staff token and returns what it
   * answered, error statuses included: the caller maps the Function's error codes. A 401 renews
   * the token and sends the call once more. `timeoutMs` bounds the whole call.
   */
  async callFunction(name: string, body: unknown, timeoutMs: number): Promise<FunctionResponse> {
    const url = `${this.urls.functionsUrl}/${name}`;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.send(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
        throw new BackendError(
          0,
          timedOut
            ? `Function ${name}: no answer within ${Math.round(timeoutMs / 1000)} s`
            : `Function ${name}: could not reach the backend (${reason})`,
        );
      }
      if (res.status === 401 && attempt === 0) {
        this.session.invalidate();
        continue;
      }
      const text = await res.text().catch(() => "");
      let json: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) json = parsed as Record<string, unknown>;
      } catch {
        /* not JSON */
      }
      return { status: res.status, body: json, retryAfter: res.headers.get("retry-after") };
    }
  }

  /**
   * Uploads one file to a Storage bucket (`POST <storage>/files`, multipart `bucket-id`, `file[]`,
   * `metadata[]`, as Support's upload through nhost-js) and returns its id.
   */
  async upload(bucketId: string, bytes: Buffer, file: { name: string; mimeType: string }): Promise<{ id: string }> {
    const url = `${this.urls.storageUrl}/files`;
    for (let attempt = 0; ; attempt++) {
      const form = new FormData();
      form.append("bucket-id", bucketId);
      form.append("file[]", new Blob([new Uint8Array(bytes)], { type: file.mimeType }), file.name);
      form.append("metadata[]", new Blob([JSON.stringify({ name: file.name })], { type: "application/json" }), "");
      const res = await this.send(url, { method: "POST", body: form });
      if (res.status === 401 && attempt === 0) {
        this.session.invalidate();
        continue;
      }
      const json = (await res.json().catch(() => null)) as
        | { id?: string; processedFiles?: { id?: string }[]; error?: { message?: string } | string }
        | null;
      if (!res.ok) {
        const detail = typeof json?.error === "string" ? json.error : json?.error?.message;
        throw new BackendError(res.status, `Storage upload of ${file.name}: HTTP ${res.status}${detail ? ` ${detail}` : ""}`);
      }
      const id = json?.processedFiles?.[0]?.id ?? json?.id;
      if (!id) throw new BackendError(res.status, `Storage upload of ${file.name}: no file id in the response`);
      return { id };
    }
  }

  /** The Hasura user id of the staff member who logged in (`created_by` of what the plugin inserts). */
  async userId(): Promise<string | null> {
    return jwtUserId(await this.session.token());
  }
}
