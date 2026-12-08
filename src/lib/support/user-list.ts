/**
 * Pure helpers of the /support user list: URL <-> state, and the Hasura `where` / `order_by`
 * of the list and its total count. No I/O, so `node --test` covers them.
 *
 * The list reads `profiles` (one row per account, `user` is its auth.users row): staff can
 * select both today, and the total comes from the staff-only `profiles_aggregate` with the
 * same `where` (CONTRACT section 1 of the Support 1.4.0 round).
 */

export const PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

export const USER_SORTS = ["created", "lastSeen", "email"] as const;
export type UserListSort = (typeof USER_SORTS)[number];
export type UserListDir = "asc" | "desc";

/** Yes / no filters: "" means "any". */
export type TriState = "" | "yes" | "no";

export type UserListParams = {
  q: string;
  plan: string;
  verified: TriState;
  disabled: TriState;
  role: string;
  sort: UserListSort;
  dir: UserListDir;
  page: number;
  size: number;
};

export const DEFAULT_USER_LIST_PARAMS: UserListParams = {
  q: "",
  plan: "",
  verified: "",
  disabled: "",
  role: "",
  sort: "created",
  dir: "desc",
  page: 1,
  size: DEFAULT_PAGE_SIZE,
};

/** Plans offered by the filter (the effective tier of a profile). */
export const PLAN_OPTIONS = ["free", "premium"] as const;
/** Roles offered by the filter. */
export const ROLE_OPTIONS = ["user", "lab", "staff", "admin"] as const;

const TOKEN_RE = /^[a-z0-9_-]{1,32}$/;
const MAX_QUERY_LENGTH = 100;
const MAX_PAGE = 1_000_000;

type SearchParamsLike = { get(name: string): string | null };

function token(value: string | null): string {
  const v = (value ?? "").trim().toLowerCase();
  return TOKEN_RE.test(v) ? v : "";
}

function triState(value: string | null): TriState {
  return value === "yes" || value === "no" ? value : "";
}

/** Reads the list state from the URL; anything invalid falls back to its default. */
export function parseUserListParams(searchParams: SearchParamsLike): UserListParams {
  const sortRaw = searchParams.get("sort");
  const sort = (USER_SORTS as readonly string[]).includes(sortRaw ?? "")
    ? (sortRaw as UserListSort)
    : DEFAULT_USER_LIST_PARAMS.sort;
  const dirRaw = searchParams.get("dir");
  // email reads naturally A to Z; dates newest first.
  const dir: UserListDir =
    dirRaw === "asc" || dirRaw === "desc" ? dirRaw : sort === "email" ? "asc" : "desc";
  const sizeRaw = Number(searchParams.get("size"));
  const size = (PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : DEFAULT_PAGE_SIZE;
  const pageRaw = Number(searchParams.get("page"));
  const page =
    Number.isInteger(pageRaw) && pageRaw >= 1 ? Math.min(pageRaw, MAX_PAGE) : 1;

  return {
    q: (searchParams.get("q") ?? "").trim().slice(0, MAX_QUERY_LENGTH),
    plan: token(searchParams.get("plan")),
    verified: triState(searchParams.get("verified")),
    disabled: triState(searchParams.get("disabled")),
    role: token(searchParams.get("role")),
    sort,
    dir,
    page,
    size,
  };
}

/** The query string of a state, leaving out every default so the URL stays short. */
export function serializeUserListParams(params: UserListParams): string {
  const out = new URLSearchParams();
  const d = DEFAULT_USER_LIST_PARAMS;
  if (params.q) out.set("q", params.q);
  if (params.plan) out.set("plan", params.plan);
  if (params.verified) out.set("verified", params.verified);
  if (params.disabled) out.set("disabled", params.disabled);
  if (params.role) out.set("role", params.role);
  const defaultDir = params.sort === "email" ? "asc" : "desc";
  if (params.sort !== d.sort) out.set("sort", params.sort);
  if (params.dir !== defaultDir) out.set("dir", params.dir);
  if (params.page !== d.page) out.set("page", String(params.page));
  if (params.size !== d.size) out.set("size", String(params.size));
  return out.toString();
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Escapes LIKE wildcards so a typed `_` or `%` matches itself. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Hasura `profiles_bool_exp` of the list and of its count. */
export function buildUserListWhere(params: UserListParams): Record<string, unknown> {
  const and: Record<string, unknown>[] = [];

  const raw = params.q.trim();
  if (raw) {
    if (UUID_RE.test(raw)) {
      and.push({ id: { _eq: raw.toLowerCase() } });
    } else {
      const term = raw.startsWith("@") ? raw.slice(1).trim() : raw;
      if (term) {
        const pattern = `%${escapeLike(term)}%`;
        and.push({
          _or: [
            { user: { email: { _ilike: pattern } } },
            { username: { _ilike: pattern } },
            { display_name: { _ilike: pattern } },
          ],
        });
      }
    }
  }

  if (params.plan) and.push({ effective_subscription_tier: { _eq: params.plan } });
  if (params.verified) and.push({ user: { emailVerified: { _eq: params.verified === "yes" } } });
  if (params.disabled) and.push({ user: { disabled: { _eq: params.disabled === "yes" } } });
  if (params.role) {
    // An account holds a role as its default role or as a row of auth.user_roles.
    and.push({
      user: {
        _or: [
          { defaultRole: { _eq: params.role } },
          { roles: { role: { _eq: params.role } } },
        ],
      },
    });
  }

  return and.length === 0 ? {} : { _and: and };
}

/** Hasura `[profiles_order_by!]`: the chosen column, then the id so pages never overlap. */
export function buildUserListOrderBy(
  params: Pick<UserListParams, "sort" | "dir">,
): Record<string, unknown>[] {
  const nulls = params.dir === "asc" ? "asc_nulls_last" : "desc_nulls_last";
  const column =
    params.sort === "email"
      ? { user: { email: params.dir } }
      : params.sort === "lastSeen"
        ? { user: { lastSeen: nulls } }
        : { user: { createdAt: params.dir } };
  return [column, { id: "asc" }];
}

export function totalPages(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / size));
}

/** Clamps a page to what exists (a deep link past the end lands on the last page). */
export function clampPage(page: number, total: number, size: number): number {
  return Math.min(Math.max(1, page), totalPages(total, size));
}

/** "1-25 of 340", or "0 users". */
export function rangeLabel(page: number, size: number, total: number): string {
  if (total === 0) return "0 users";
  const from = (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  return `${from}-${to} of ${total}`;
}

export function hasActiveFilters(params: UserListParams): boolean {
  return Boolean(params.q || params.plan || params.verified || params.disabled || params.role);
}
