"use client";

import Link from "next/link";
import { type SubmitEvent, useId, useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, KeyRound } from "lucide-react";
import { Badge, Button, Card, Input, TableSkeleton } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { useIsAdmin } from "@/hooks/use-is-staff";
import { useStaffFetch, useStaffSWR } from "@/hooks/use-staff-fetch";
import { useUnsavedGuard } from "@/hooks/use-unsaved-guard";
import { useUserData } from "@nhost/react";
import { cn } from "@/lib/utils";
import {
  ML_TOKEN_DEFAULT_EXPIRY_DAYS,
  ML_TOKEN_EXPIRY_PRESETS,
  ML_TOKEN_NOTE_MAX,
  expiresAtOnDate,
  expiryDateBounds,
  expiryError,
  mlTokenStatus,
  type MlToken,
  type MlTokenCreateResponse,
  type MlTokenListResponse,
  type MlTokenRevokeResponse,
} from "@/lib/lab/ml-tokens";

const LIST_KEY = "/api/lab/ml-tokens";
const LEAVE_MESSAGE = "The new token is not shown again once you leave. Leave anyway?";

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function MlTokensPage() {
  const isAdmin = useIsAdmin();
  if (!isAdmin) {
    return (
      <Card>
        <h1 className="text-lg font-semibold">ML access tokens</h1>
        <p className="mt-2 text-sm text-zinc-600">Only an admin can manage the ML access tokens.</p>
      </Card>
    );
  }
  return <MlTokensAdmin />;
}

function MlTokensAdmin() {
  const { data, error, isLoading, mutate } = useStaffSWR<MlTokenListResponse>(LIST_KEY);
  const [created, setCreated] = useState<MlTokenCreateResponse | null>(null);
  // Once the panel closes, focus goes back to the form that replaces it (not on first load).
  const [focusForm, setFocusForm] = useState(false);
  useUnsavedGuard(created !== null, LEAVE_MESSAGE);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <KeyRound className="h-5 w-5 text-zinc-500" />
          ML access tokens
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Personal access tokens of the ML service account, the only holder of the read-only role{" "}
          <code className="text-xs">ml_reader</code> (catalog, Lab exercises and sets, Lab sensor files). The ML
          download script exchanges a token for a session (access tokens last 15 minutes and are refreshed). A token is
          shown once, when it is created; only its hash is stored.
        </p>
      </div>

      {data && <ServiceAccountStatus account={data.serviceAccount} />}

      {created ? (
        <NewTokenPanel
          created={created}
          onDone={() => {
            setFocusForm(true);
            setCreated(null);
          }}
        />
      ) : (
        <CreateTokenForm
          autoFocus={focusForm}
          onCreated={async (result) => {
            setCreated(result);
            await mutate();
          }}
          // A failed create may still have created the token (a timeout after the backend wrote it):
          // reload the list so it shows up and can be revoked.
          onFailed={() => void mutate()}
        />
      )}

      <Card className="p-0">
        <div className="border-b border-zinc-100 px-4 py-3">
          <h2 className="font-medium">Tokens</h2>
          <p className="text-xs text-zinc-500">
            Newest first. Expired tokens no longer sign in but stay listed until revoked.
          </p>
        </div>
        {isLoading && !data ? (
          <TableSkeleton rows={3} />
        ) : error ? (
          <p className="p-4 text-sm text-red-600">{error.message}</p>
        ) : (
          <TokenTable
            tokens={data?.tokens ?? []}
            highlightId={created?.token.id}
            onRevoked={(id) => {
              // The token in the panel is dead once revoked: no point keeping it, or the leave prompt.
              // Read the current panel, not the one of the render the revoke started in. If it closes,
              // focus goes to the form that replaces it, as after "I have stored it" (autoFocus acts
              // only when the form mounts, so setting it while the form is shown changes nothing).
              if (id) {
                setFocusForm(true);
                setCreated((current) => (current?.token.id === id ? null : current));
              }
              void mutate();
            }}
          />
        )}
      </Card>
    </div>
  );
}

function ServiceAccountStatus({ account }: { account: MlTokenListResponse["serviceAccount"] }) {
  if (!account.exists) {
    return (
      <p className="text-sm text-zinc-600">
        The ML service account does not exist yet: the first token creates it.
      </p>
    );
  }
  if (!account.disabled) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        The ML service account is disabled: no token signs in, valid or not. Enable it from{" "}
        <Link href={`/support/${account.id}`} className="font-medium underline">
          its user page
        </Link>
        .
      </p>
    </div>
  );
}

type ExpiryChoice = { kind: "preset"; days: number } | { kind: "date"; date: string };

function CreateTokenForm({
  autoFocus,
  onCreated,
  onFailed,
}: {
  autoFocus: boolean;
  onCreated: (result: MlTokenCreateResponse) => Promise<void>;
  onFailed: () => void;
}) {
  const staffFetch = useStaffFetch();
  const previewId = useId();
  const [expiry, setExpiry] = useState<ExpiryChoice>({ kind: "preset", days: ML_TOKEN_DEFAULT_EXPIRY_DAYS });
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now());
  const bounds = useMemo(() => expiryDateBounds(openedAt), [openedAt]);
  // What a picked date becomes: the end of that day, or the current time on the last day allowed.
  const datePreview = expiry.kind === "date" && expiry.date ? expiresAtOnDate(expiry.date, openedAt) : null;

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // A preset goes as days: the server computes the expiry on its own clock. A picked date is
    // the end of a local day, which only the browser knows, so it goes as a timestamp.
    let choice: { days: number } | { expiresAt: string };
    if (expiry.kind === "preset") {
      choice = { days: expiry.days };
    } else {
      const expiresAt = expiresAtOnDate(expiry.date);
      const invalid = expiresAt ? expiryError(expiresAt) : "Choose an expiry date.";
      if (invalid || !expiresAt) {
        setMessage(invalid);
        return;
      }
      choice = { expiresAt };
    }
    setSaving(true);
    setMessage(null);
    try {
      const result = (await staffFetch(LIST_KEY, {
        method: "POST",
        body: JSON.stringify({ ...choice, note: note.trim() || undefined }),
      })) as MlTokenCreateResponse;
      setNote("");
      await onCreated(result);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Creating the token failed");
      onFailed();
    } finally {
      setSaving(false);
    }
  }

  const selectValue = expiry.kind === "preset" ? String(expiry.days) : "date";

  return (
    <Card>
      <form className="flex flex-col gap-3" onSubmit={onSubmit}>
        <h2 className="font-medium">New token</h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="flex flex-col gap-1 text-xs text-zinc-500">
            Expires
            <select
              autoFocus={autoFocus}
              className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-500 focus:ring-1 focus:ring-zinc-400"
              value={selectValue}
              onChange={(event) =>
                setExpiry(
                  event.target.value === "date"
                    ? { kind: "date", date: "" }
                    : { kind: "preset", days: Number(event.target.value) },
                )
              }
            >
              {ML_TOKEN_EXPIRY_PRESETS.map((days) => (
                <option key={days} value={days}>
                  In {days} days
                </option>
              ))}
              <option value="date">On a date…</option>
            </select>
          </label>
          {expiry.kind === "date" && (
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1 text-xs text-zinc-500">
                Date
                <Input
                  type="date"
                  min={bounds.min}
                  max={bounds.max}
                  value={expiry.date}
                  onChange={(event) => setExpiry({ kind: "date", date: event.target.value })}
                  aria-describedby={datePreview ? previewId : undefined}
                  required
                />
              </label>
              {datePreview && (
                <span id={previewId} className="text-[11px] text-zinc-500">
                  Expires {formatDate(datePreview)}
                </span>
              )}
            </div>
          )}
          <label className="flex flex-1 flex-col gap-1 text-xs text-zinc-500">
            Note (optional): what the token is for
            <Input
              value={note}
              maxLength={ML_TOKEN_NOTE_MAX}
              placeholder="e.g. training cluster"
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
        </div>
        {message && <p className="text-sm text-red-600">{message}</p>}
        <div>
          <Button type="submit" disabled={saving}>
            {saving ? "Creating…" : "Create token"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function NewTokenPanel({ created, onDone }: { created: MlTokenCreateResponse; onDone: () => void }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(created.personalAccessToken);
      setCopied(true);
    } catch {
      toast.error("Could not copy. Select the token and copy it by hand.");
    }
  }

  return (
    <Card className="border-emerald-300 bg-emerald-50/50">
      <h2 className="font-medium">Token created</h2>
      <div className="mt-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Copy it now and store it where the ML script reads it. <strong>It cannot be shown again</strong>: if it is
          lost, revoke it and create another.
        </p>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Input
          readOnly
          value={created.personalAccessToken}
          aria-label="New ML access token"
          className="font-mono"
          // The form that had focus is gone: focus lands here, selected and ready to copy.
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button type="button" variant="secondary" onClick={copy}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <span role="status" className="sr-only">
          {copied ? "Token copied to the clipboard" : ""}
        </span>
      </div>
      <p className="mt-2 text-xs text-zinc-600">
        Expires {formatDate(created.token.expiresAt)}
        {created.token.note ? ` · ${created.token.note}` : ""}
      </p>
      <div className="mt-3">
        <Button type="button" onClick={onDone}>
          I have stored it
        </Button>
      </div>
    </Card>
  );
}

function TokenTable({
  tokens,
  highlightId,
  onRevoked,
}: {
  tokens: MlToken[];
  highlightId?: string;
  /** After a revoke attempt; `id` when that token was revoked. */
  onRevoked: (id?: string) => void;
}) {
  const staffFetch = useStaffFetch();
  const confirm = useConfirm();
  const toast = useToast();
  const me = useUserData();
  const [revoking, setRevoking] = useState<string | null>(null);
  // Statuses are read against the time the page opened; "Expires soon" spans days, so that is enough.
  const [now] = useState(() => Date.now());

  async function revoke(token: MlToken) {
    const ok = await confirm({
      title: "Revoke this token?",
      description:
        `${token.note ? `"${token.note}": ` : ""}it stops signing in right away, and every session of the ML ` +
        "service account ends: scripts using another token sign in again with it. An access token already " +
        "issued stays valid for up to 15 minutes.",
      confirmLabel: "Revoke",
      variant: "danger",
    });
    if (!ok) return;
    setRevoking(token.id);
    let revokedId: string | undefined;
    try {
      const result = (await staffFetch(`${LIST_KEY}/${token.id}`, { method: "DELETE" })) as MlTokenRevokeResponse;
      revokedId = token.id;
      const sessions = result.sessionsEnded;
      toast.success(
        `Token revoked${sessions ? `; ${sessions} session${sessions === 1 ? "" : "s"} of the service account ended` : ""}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Revoking the token failed");
    } finally {
      setRevoking(null);
      onRevoked(revokedId);
    }
  }

  if (tokens.length === 0) {
    return <p className="p-4 text-sm text-zinc-500">No tokens.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
          <tr>
            <th className="px-4 py-2 font-medium">Note</th>
            <th className="px-4 py-2 font-medium">Created</th>
            <th className="px-4 py-2 font-medium">Expires</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {tokens.map((token) => {
            const status = mlTokenStatus(token, now);
            return (
              <tr
                key={token.id}
                className={cn("border-t border-zinc-100", token.id === highlightId && "bg-emerald-50/60")}
              >
                <td className="px-4 py-2">
                  {token.note ?? <span className="text-zinc-400">—</span>}
                  <div className="font-mono text-[11px] text-zinc-400">{token.id}</div>
                </td>
                <td className="px-4 py-2 whitespace-nowrap">
                  {formatDate(token.createdAt)}
                  {token.createdBy && (
                    <div className="text-[11px] text-zinc-400">
                      {token.createdBy === me?.id ? "by you" : `by ${token.createdBy.slice(0, 8)}…`}
                    </div>
                  )}
                </td>
                <td className="px-4 py-2 whitespace-nowrap">{formatDate(token.expiresAt)}</td>
                <td className="px-4 py-2">
                  <Badge
                    className={cn(
                      status === "active" && "bg-emerald-100 text-emerald-800",
                      status === "expiring" && "bg-amber-100 text-amber-800",
                      status === "expired" && "bg-zinc-200 text-zinc-600",
                    )}
                  >
                    {status === "active" ? "Active" : status === "expiring" ? "Expires soon" : "Expired"}
                  </Badge>
                </td>
                <td className="px-4 py-2 text-right">
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    disabled={revoking !== null}
                    aria-label={`Revoke token ${token.note ?? token.id}`}
                    onClick={() => revoke(token)}
                  >
                    {revoking === token.id ? "Revoking…" : "Revoke"}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
