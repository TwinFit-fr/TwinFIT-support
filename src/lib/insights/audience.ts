import type { AudienceDimension, StatsAudienceRow } from "./types.ts";

/** One bar of an audience chart. */
export type AudienceBucket = { key: string; label: string; users: number; share: number };

const AGE_BANDS = ["under_18", "18_24", "25_34", "35_44", "45_54", "55_plus"] as const;
const AGE_LABELS: Record<string, string> = {
  under_18: "Under 18",
  "18_24": "18–24",
  "25_34": "25–34",
  "35_44": "35–44",
  "45_54": "45–54",
  "55_plus": "55+",
};
// Gender is stored as the app sends it, lower-cased by the backend ("unknown" when empty).
const GENDER_LABELS: Record<string, string> = { male: "Male", female: "Female" };
const GENDER_ORDER = ["male", "female"];
const SESSIONS_ORDER = ["1", "2", "3", "4", "5", "6", "7"];

/** Keys that always close a chart: small buckets merged by the backend, then unknown. */
const TAIL = ["other", "unknown"];

/** `Europe/Paris` stays as is; any other raw value is shown as the backend returned it. */
export function bucketLabel(dimension: AudienceDimension, key: string): string {
  if (key === "other") return dimension === "timezone" ? "Other time zones" : "Other (fewer than 5 users each)";
  if (key === "unknown") return "Unknown";
  if (dimension === "age_band") return AGE_LABELS[key] ?? key;
  if (dimension === "gender") return GENDER_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
  if (dimension === "sessions_per_week") return key === "1" ? "1 session" : `${key} sessions`;
  return key;
}

function order(dimension: AudienceDimension, rows: readonly StatsAudienceRow[]): StatsAudienceRow[] {
  const fixed: readonly string[] | null =
    dimension === "age_band" ? AGE_BANDS : dimension === "sessions_per_week" ? SESSIONS_ORDER : dimension === "gender" ? GENDER_ORDER : null;
  const rank = (key: string): number => {
    const tail = TAIL.indexOf(key);
    if (tail >= 0) return 1_000 + tail;
    const i = fixed ? fixed.indexOf(key) : -1;
    return i >= 0 ? i : 500;
  };
  return [...rows].sort((a, b) => {
    const d = rank(a.key) - rank(b.key);
    if (d !== 0) return d;
    // Not in a fixed list (other genders, time zones): biggest first, then by name.
    return b.users - a.users || a.key.localeCompare(b.key);
  });
}

/**
 * The buckets of one dimension, in reading order (age bands and sessions per week in their natural
 * order, genders male / female first, time zones biggest first; "Other" then "Unknown" last),
 * with each bucket's share of the users shown. The backend already hides buckets under 5 users,
 * so the shares are of the visible users.
 */
export function audienceBuckets(rows: readonly StatsAudienceRow[], dimension: AudienceDimension): AudienceBucket[] {
  const own = rows.filter((r) => r.dimension === dimension && r.users > 0);
  const total = own.reduce((sum, r) => sum + r.users, 0);
  return order(dimension, own).map((r) => ({
    key: r.key,
    label: bucketLabel(dimension, r.key),
    users: r.users,
    share: total > 0 ? r.users / total : 0,
  }));
}

export function totalUsers(buckets: readonly AudienceBucket[]): number {
  return buckets.reduce((sum, b) => sum + b.users, 0);
}
