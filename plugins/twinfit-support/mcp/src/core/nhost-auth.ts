/** The Nhost Auth calls the login needs: email code sign-in and personal access tokens. */

export type AuthSession = {
  accessToken: string;
  user?: { roles?: string[] } | null;
};

/** `https://<subdomain>.<service>.<region>.nhost.run[:port]/v1`; `port` only for a local stack not on 443. */
export function nhostServiceUrl(service: string, subdomain: string, region: string, port = ""): string {
  return `https://${subdomain}.${service}.${region}.nhost.run${port ? `:${port}` : ""}/v1`;
}

export function authBaseUrl(subdomain: string, region: string, port = ""): string {
  return nhostServiceUrl("auth", subdomain, region, port);
}

async function post<T>(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
  accessToken?: string,
): Promise<T> {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string } & T;
  if (!res.ok) {
    const path = new URL(url).pathname.replace(/^\/v1/, "");
    throw new Error(`${path}: ${data.message || data.error || `HTTP ${res.status}`}`);
  }
  return data;
}

/** Sends a sign-in code to the email (the same flow as Support's login). */
export async function sendEmailCode(base: string, email: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await post(fetchImpl, `${base}/signin/otp/email`, { email });
}

/** Exchanges the emailed code for a session. */
export async function verifyEmailCode(
  base: string,
  email: string,
  otp: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AuthSession> {
  const { session } = await post<{ session?: AuthSession | null }>(fetchImpl, `${base}/signin/otp/email/verify`, {
    email,
    otp,
  });
  if (!session?.accessToken) throw new Error("/signin/otp/email/verify: no session returned");
  return session;
}

/** Signs in with a personal access token (to check a pasted one before saving it). */
export async function signInWithToken(
  base: string,
  personalAccessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AuthSession> {
  const { session } = await post<{ session?: AuthSession | null }>(fetchImpl, `${base}/signin/pat`, {
    personalAccessToken,
  });
  if (!session?.accessToken) throw new Error("/signin/pat: no session returned");
  return session;
}

/** Whether the account can use Support (staff or admin role). */
export function isStaff(session: AuthSession): boolean {
  const roles = session.user?.roles ?? [];
  return roles.includes("staff") || roles.includes("admin");
}

/** Creates a personal access token for the signed-in user, valid until `expiresAt`. */
export async function createPersonalAccessToken(
  base: string,
  session: AuthSession,
  expiresAt: Date,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const { personalAccessToken } = await post<{ personalAccessToken?: string }>(
    fetchImpl,
    `${base}/pat`,
    { expiresAt: expiresAt.toISOString(), metadata: { name: "twinfit-support Claude Code plugin" } },
    session.accessToken,
  );
  if (!personalAccessToken) throw new Error("/pat: no token returned");
  return personalAccessToken;
}
