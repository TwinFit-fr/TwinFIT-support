"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Search, ArrowRight, ArrowDown, ArrowUp, Ban, MailCheck } from "lucide-react";
import { RoleBadges } from "@/components/support/role-badges";
import { Badge, Button, Card, Input, Skeleton, TableSkeleton } from "@/components/ui/primitives";
import { useStaffSWR } from "@/hooks/use-staff-fetch";
import { formatDate } from "@/lib/support/format";
import type { SupportUserListPage, SupportUserListRow, SupportUserSearchHit } from "@/lib/support/types";
import {
  PAGE_SIZES,
  PLAN_OPTIONS,
  ROLE_OPTIONS,
  hasActiveFilters,
  parseUserListParams,
  rangeLabel,
  serializeUserListParams,
  totalPages,
  type TriState,
  type UserListParams,
  type UserListSort,
} from "@/lib/support/user-list";

const MIN_CHARS = 1;
const SELECT_CLASS =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500";

function SearchResultRow({ hit }: { hit: SupportUserSearchHit }) {
  const label = hit.display_name || hit.username || hit.email;

  return (
    <Link
      href={`/support/${hit.id}`}
      className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-zinc-50"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate font-medium text-zinc-900">{label}</p>
          <Badge className="bg-zinc-900 text-white capitalize">{hit.effective_subscription_tier}</Badge>
          {hit.emailVerified ? (
            <Badge className="flex items-center gap-1 border border-emerald-200 bg-emerald-50 text-emerald-700">
              <MailCheck className="h-3 w-3" /> Verified
            </Badge>
          ) : (
            <Badge className="border border-amber-200 bg-amber-50 text-amber-700">
              Unverified
            </Badge>
          )}
          {hit.disabled && (
            <Badge className="flex items-center gap-1 border border-red-200 bg-red-50 text-red-700">
              <Ban className="h-3 w-3" /> Disabled
            </Badge>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-zinc-500">
          {hit.email}
          {hit.username ? ` · @${hit.username}` : ""}
        </p>
        <RoleBadges
          defaultRole={hit.defaultRole}
          roles={hit.roles}
          className="mt-2"
        />
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" />
    </Link>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600">
      <span className="mb-1 block">{label}</span>
      <select className={SELECT_CLASS} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const TRI_OPTIONS = (yes: string, no: string) => [
  { value: "", label: "Any" },
  { value: "yes", label: yes },
  { value: "no", label: no },
];

function SortHeader({
  label,
  column,
  params,
  onSort,
}: {
  label: string;
  column: UserListSort;
  params: UserListParams;
  onSort: (column: UserListSort) => void;
}) {
  const active = params.sort === column;
  const Icon = params.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className="px-3 py-2 text-left"
      aria-sort={active ? (params.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold uppercase tracking-wider text-zinc-600 hover:text-zinc-900"
      >
        {label}
        {active && <Icon className="h-3 w-3" />}
      </button>
    </th>
  );
}

function UserRow({ row }: { row: SupportUserListRow }) {
  const router = useRouter();
  const name = row.display_name || row.username;
  return (
    <tr
      onClick={() => router.push(`/support/${row.id}`)}
      className="cursor-pointer border-t border-zinc-100 transition-colors hover:bg-zinc-50"
    >
      <td className="max-w-56 px-3 py-2.5">
        <Link
          href={`/support/${row.id}`}
          onClick={(e) => e.stopPropagation()}
          className="block truncate font-medium text-zinc-900 hover:underline"
        >
          {name || "—"}
        </Link>
        {row.username && row.display_name && (
          <p className="truncate text-xs text-zinc-500">@{row.username}</p>
        )}
      </td>
      <td className="max-w-64 truncate px-3 py-2.5 text-zinc-700">{row.email}</td>
      <td className="px-3 py-2.5">
        <Badge className="bg-zinc-900 text-white capitalize">{row.effective_subscription_tier}</Badge>
      </td>
      <td className="px-3 py-2.5">
        {row.emailVerified ? (
          <Badge className="flex w-fit items-center gap-1 border border-emerald-200 bg-emerald-50 text-emerald-700">
            <MailCheck className="h-3 w-3" /> Verified
          </Badge>
        ) : (
          <Badge className="border border-amber-200 bg-amber-50 text-amber-700">Unverified</Badge>
        )}
      </td>
      <td className="px-3 py-2.5">
        {row.disabled ? (
          <Badge className="flex w-fit items-center gap-1 border border-red-200 bg-red-50 text-red-700">
            <Ban className="h-3 w-3" /> Disabled
          </Badge>
        ) : (
          <span className="text-zinc-400">—</span>
        )}
      </td>
      <td className="px-3 py-2.5">
        <RoleBadges defaultRole={row.defaultRole} roles={row.roles} />
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-zinc-600">{formatDate(row.createdAt)}</td>
      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-zinc-600">{formatDate(row.lastSeen)}</td>
    </tr>
  );
}

function UserList({
  params,
  update,
}: {
  params: UserListParams;
  update: (patch: Partial<UserListParams>, opts?: { keepPage?: boolean; replace?: boolean }) => void;
}) {
  const key = `/api/support/user-list?${serializeUserListParams(params)}`;
  const { data, error, isLoading, isValidating } = useStaffSWR<SupportUserListPage & { page: number }>(
    key,
    { shouldRetryOnError: false },
  );

  // A link past the last page: the server answers with the last one, follow it.
  useEffect(() => {
    // Only once the current request answered: while it loads, SWR keeps the previous page's data.
    if (data && !isValidating && data.page !== params.page) update({ page: data.page }, { keepPage: true, replace: true });
  }, [data, isValidating, params.page, update]);

  function onSort(column: UserListSort) {
    if (params.sort === column) update({ dir: params.dir === "asc" ? "desc" : "asc" });
    else update({ sort: column, dir: column === "email" ? "asc" : "desc" });
  }

  const total = data?.total ?? 0;
  const pages = totalPages(total, params.size);
  const filtered = hasActiveFilters(params);

  return (
    <Card className="p-0">
      <div className="grid gap-3 border-b border-zinc-100 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <FilterSelect
          label="Plan"
          value={params.plan}
          onChange={(plan) => update({ plan })}
          options={[
            { value: "", label: "Any" },
            ...PLAN_OPTIONS.map((p) => ({ value: p, label: p })),
          ]}
        />
        <FilterSelect
          label="Email"
          value={params.verified}
          onChange={(verified) => update({ verified: verified as TriState })}
          options={TRI_OPTIONS("Verified", "Unverified")}
        />
        <FilterSelect
          label="Account"
          value={params.disabled}
          onChange={(disabled) => update({ disabled: disabled as TriState })}
          options={TRI_OPTIONS("Disabled", "Enabled")}
        />
        <FilterSelect
          label="Role"
          value={params.role}
          onChange={(role) => update({ role })}
          options={[
            { value: "", label: "Any" },
            ...ROLE_OPTIONS.map((r) => ({ value: r, label: r })),
          ]}
        />
        <FilterSelect
          label="Per page"
          value={String(params.size)}
          onChange={(size) => update({ size: Number(size) })}
          options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))}
        />
      </div>

      {error ? (
        <p className="p-4 text-sm text-red-600">{error.message || "Could not load the users"}</p>
      ) : isLoading && !data ? (
        <div className="p-4">
          <TableSkeleton />
        </div>
      ) : (
        <div className={`overflow-x-auto ${isValidating ? "opacity-70" : ""}`}>
          <table className="w-full text-sm">
            <thead className="bg-zinc-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  User
                </th>
                <SortHeader label="Email" column="email" params={params} onSort={onSort} />
                <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Plan
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Verified
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Disabled
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Roles
                </th>
                <SortHeader label="Signed up" column="created" params={params} onSort={onSort} />
                <SortHeader label="Last seen" column="lastSeen" params={params} onSort={onSort} />
              </tr>
            </thead>
            <tbody>
              {(data?.rows ?? []).map((row) => (
                <UserRow key={row.id} row={row} />
              ))}
              {data && data.rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-sm text-zinc-500">
                    {filtered ? "No users match these filters." : "No users."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 p-3 text-sm text-zinc-600">
        <span>{data ? rangeLabel(params.page, params.size, total) : "Loading…"}</span>
        <div className="flex items-center gap-2">
          <span>
            Page {Math.min(params.page, pages)} of {pages}
          </span>
          <Button
            variant="secondary"
            disabled={params.page <= 1}
            onClick={() => update({ page: params.page - 1 }, { keepPage: true })}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={params.page >= pages}
            onClick={() => update({ page: params.page + 1 }, { keepPage: true })}
          >
            Next
          </Button>
        </div>
      </div>
    </Card>
  );
}

function SupportSearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = parseUserListParams(searchParams);
  const initialQuery = params.q;
  const containerRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const paramsRef = useRef(params);
  useEffect(() => {
    paramsRef.current = params;
  });

  // Filters, sort and page live in the URL; any change but a page move goes back to page 1.
  const update = useCallback(
    (patch: Partial<UserListParams>, opts?: { keepPage?: boolean; replace?: boolean }) => {
      const next = { ...paramsRef.current, ...patch };
      if (!opts?.keepPage) next.page = 1;
      const qs = serializeUserListParams(next);
      const url = qs ? `/support?${qs}` : "/support";
      if (opts?.replace) router.replace(url);
      else router.push(url);
    },
    [router],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = query.trim();
      setDebouncedQuery(next);
      if (next !== paramsRef.current.q) update({ q: next }, { replace: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [query, update]);

  const typeaheadTerm = debouncedQuery.length >= MIN_CHARS ? debouncedQuery : null;

  const {
    data: searchData,
    error: searchError,
    isValidating: searching,
  } = useStaffSWR<{ results: SupportUserSearchHit[] }>(
    typeaheadTerm ? `/api/support/search?q=${encodeURIComponent(typeaheadTerm)}` : null,
    {
      shouldRetryOnError: false,
      keepPreviousData: false,
      dedupingInterval: 300,
    },
  );

  const suggestions = searchData?.results ?? [];
  const searchErrorMessage = searchError
    ? searchError.message || "Search failed"
    : null;

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  function onSearch(event: FormEvent) {
    event.preventDefault();
    const next = query.trim();
    if (!next) return;

    if (suggestions.length === 1) {
      router.push(`/support/${suggestions[0].id}`);
      return;
    }

    if (suggestions.length > 0) {
      setDropdownOpen(true);
      return;
    }

    // Fall back: treat as exact id / email / username open
    if (next.length >= MIN_CHARS) {
      setDropdownOpen(true);
    }
  }

  const showDropdown = dropdownOpen && Boolean(typeaheadTerm);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900">User Support</h1>
        <p className="mt-1 text-sm text-zinc-500">
          All users, newest first. Type to filter by email, username or display name, or paste a user id.
        </p>
      </div>

      <Card className="p-4">
        <form onSubmit={onSearch} className="flex flex-col gap-3 sm:flex-row">
          <div ref={containerRef} className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <Input
              placeholder="Filter by email, @username, name or user id…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setDropdownOpen(true);
              }}
              onFocus={() => setDropdownOpen(true)}
              className="pl-9"
              autoComplete="off"
            />


            {showDropdown && (
              <div className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-lg">
                {searching && (
                  <div className="px-3 py-3 text-xs text-zinc-500">Searching…</div>
                )}
                {!searching && searchErrorMessage && (
                  <div className="px-3 py-3 text-xs text-red-600">{searchErrorMessage}</div>
                )}
                {!searching && !searchErrorMessage && suggestions.length === 0 && (
                  <div className="px-3 py-3 text-xs text-zinc-500">
                    No users match &quot;{typeaheadTerm}&quot;.
                  </div>
                )}
                {!searching && suggestions.length > 0 && (
                  <div className="divide-y divide-zinc-100 p-1">
                    {suggestions.map((hit) => (
                      <SearchResultRow key={hit.id} hit={hit} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <Button type="submit" disabled={searching}>
            {searching ? "Searching…" : "Search"}
          </Button>
        </form>
      </Card>

      <UserList params={params} update={update} />
    </div>
  );
}

export default function SupportSearchPage() {
  return (
    <Suspense fallback={<Card className="p-6"><Skeleton className="h-10 w-full" /></Card>}>
      <SupportSearchContent />
    </Suspense>
  );
}
