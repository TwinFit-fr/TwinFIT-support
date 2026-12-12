import { ratio } from "./series.ts";
import type { StatsConversionRow, StatsPlanRow } from "./types.ts";

/** The dimensions of `support_stats_plans`. */
export type PlanDimension = "tier" | "entitlement_source" | "play_state" | "play_auto_renewing" | "play_base_plan";

/** Most bars a category chart shows before the smallest are folded into "Other". */
export const MAX_BUCKETS = 8;

export type Bucket = { key: string; label: string; users: number; share: number | null };

/** Play `subscriptionState` values, as the backend stores and returns them. */
export const PLAY_ACTIVE = "SUBSCRIPTION_STATE_ACTIVE";

/** Effective source of users without a live entitlement (free). */
export const NO_ENTITLEMENT = "none";

const LABELS: Record<PlanDimension, Record<string, string>> = {
  tier: { premium: "Premium", free: "Free" },
  entitlement_source: { google_play: "Google Play", manual: "Support grant", none: "No entitlement" },
  play_state: {
    SUBSCRIPTION_STATE_ACTIVE: "Active",
    SUBSCRIPTION_STATE_IN_GRACE_PERIOD: "Grace period",
    SUBSCRIPTION_STATE_ON_HOLD: "On hold",
    SUBSCRIPTION_STATE_PAUSED: "Paused",
    SUBSCRIPTION_STATE_CANCELED: "Canceled, not yet expired",
    SUBSCRIPTION_STATE_EXPIRED: "Expired",
    SUBSCRIPTION_STATE_PENDING: "Pending payment",
    SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: "Pending purchase canceled",
    SUBSCRIPTION_STATE_UNSPECIFIED: "Unspecified",
  },
  play_auto_renewing: { true: "Auto-renew on", false: "Auto-renew off" },
  // The Play product `premium` has the base plans `monthly` and `yearly` (backend API_FUNCTIONS_CONTRACT).
  play_base_plan: { monthly: "Monthly", yearly: "Yearly", unknown: "Unknown" },
};

/** Fixed order of the buckets that have one; the others follow by size. */
const ORDER: Partial<Record<PlanDimension, string[]>> = {
  tier: ["premium", "free"],
  entitlement_source: ["google_play", "manual", "none"],
  play_auto_renewing: ["true", "false"],
  play_base_plan: ["monthly", "yearly", "unknown"],
  // Premium now first (active, grace, canceled until expiry), then no access yet or any more.
  play_state: [
    "SUBSCRIPTION_STATE_ACTIVE",
    "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
    "SUBSCRIPTION_STATE_CANCELED",
    "SUBSCRIPTION_STATE_ON_HOLD",
    "SUBSCRIPTION_STATE_PAUSED",
    "SUBSCRIPTION_STATE_PENDING",
    "SUBSCRIPTION_STATE_EXPIRED",
    "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED",
    "SUBSCRIPTION_STATE_UNSPECIFIED",
  ],
};

/** `on_hold` → `On hold`, `SUBSCRIPTION_STATE_NEW_ONE` → `New one`, for a key the backend adds without a label here. */
export function humanize(key: string): string {
  const text = key.replace(/^SUBSCRIPTION_STATE_/, "").toLowerCase().replace(/[_-]+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : key;
}

export function bucketLabel(dimension: PlanDimension, key: string): string {
  return LABELS[dimension][key] ?? humanize(key);
}

/** Users of one dimension, labelled and ordered, the smallest folded into "Other" past {@link MAX_BUCKETS}. */
export function bucketsOf(rows: readonly StatsPlanRow[], dimension: PlanDimension): Bucket[] {
  const merged = new Map<string, number>();
  for (const row of rows) {
    if (row.dimension === dimension) merged.set(row.key, (merged.get(row.key) ?? 0) + row.users);
  }
  const order = ORDER[dimension] ?? [];
  const rank = (key: string) => {
    const i = order.indexOf(key);
    return i === -1 ? order.length : i;
  };
  let items = [...merged].map(([key, users]) => ({ key, users }));
  items.sort((a, b) => rank(a.key) - rank(b.key) || b.users - a.users || a.key.localeCompare(b.key));
  if (items.length > MAX_BUCKETS) {
    const bySize = [...items].sort((a, b) => b.users - a.users || a.key.localeCompare(b.key));
    const keep = new Set(bySize.slice(0, MAX_BUCKETS - 1).map((i) => i.key));
    const rest = items.filter((i) => !keep.has(i.key));
    items = [...items.filter((i) => keep.has(i.key)), { key: "other", users: rest.reduce((n, i) => n + i.users, 0) }];
  }
  const total = items.reduce((n, i) => n + i.users, 0);
  return items.map((i) => ({
    key: i.key,
    label: bucketLabel(dimension, i.key),
    users: i.users,
    share: ratio(i.users, total),
  }));
}

export function totalOf(buckets: readonly Bucket[]): number {
  return buckets.reduce((n, b) => n + b.users, 0);
}

export type ConversionPoint = {
  period_start: string;
  signups: number;
  premium_now: number;
  ever_premium: number;
  /** premium_now / signups, 0..1; null for a month with no sign-ups. */
  rate_now: number | null;
  rate_ever: number | null;
};

/** One point per sign-up month (the chart's period), with its conversion rates. */
export function conversionPoints(rows: readonly StatsConversionRow[]): ConversionPoint[] {
  return rows
    .map((r) => ({
      period_start: String(r.cohort_month).slice(0, 10),
      signups: r.signups,
      premium_now: r.premium_now,
      ever_premium: r.ever_premium,
      rate_now: ratio(r.premium_now, r.signups),
      rate_ever: ratio(r.ever_premium, r.signups),
    }))
    .sort((a, b) => a.period_start.localeCompare(b.period_start));
}

/** Conversion of all the cohorts together. */
export function overallConversion(points: readonly ConversionPoint[]): {
  signups: number;
  premium_now: number;
  ever_premium: number;
  rate_now: number | null;
  rate_ever: number | null;
} {
  const signups = points.reduce((n, p) => n + p.signups, 0);
  const premium_now = points.reduce((n, p) => n + p.premium_now, 0);
  const ever_premium = points.reduce((n, p) => n + p.ever_premium, 0);
  return { signups, premium_now, ever_premium, rate_now: ratio(premium_now, signups), rate_ever: ratio(ever_premium, signups) };
}
