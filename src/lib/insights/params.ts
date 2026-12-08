import { z } from "zod";
import {
  GRANULARITIES,
  addDays,
  addMonths,
  daysBetween,
  isIsoDate,
  isValidTimeZone,
  nextPeriodStart,
  periodEnd,
  periodStart,
  type Granularity,
} from "./dates.ts";

/** Time zone of every Insights number unless the URL names another. */
export const DEFAULT_TZ = "Europe/Paris";

/** Longest range the stats functions accept, in days (both ends included). */
export const MAX_RANGE_DAYS = 731;

export type RangePreset = "30d" | "90d" | "12m" | "custom";

export const RANGE_PRESETS: readonly { id: RangePreset; label: string }[] = [
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "12m", label: "12 months" },
  { id: "custom", label: "Custom" },
];

/** The shared Insights controls as they are kept in the URL (`range`, `from`, `to`, `g`, `tz`). */
export type InsightsControls = {
  range: RangePreset;
  /** Custom range only; ignored by the presets. */
  from: string | null;
  to: string | null;
  /** null = the range's default granularity. */
  granularity: Granularity | null;
  tz: string;
};

/** A range ready for the stats functions: aligned on whole periods, at most {@link MAX_RANGE_DAYS}. */
export type ResolvedRange = {
  from: string;
  to: string;
  granularity: Granularity;
  tz: string;
  /** Days in [from, to], both included. */
  days: number;
};

const isPreset = (value: string | null): value is RangePreset =>
  value === "30d" || value === "90d" || value === "12m" || value === "custom";

const isGranularity = (value: string | null): value is Granularity =>
  value !== null && (GRANULARITIES as readonly string[]).includes(value);

/** Reads the controls from a query string; anything missing or invalid falls back to the default. */
export function parseInsightsControls(params: URLSearchParams): InsightsControls {
  const range = params.get("range");
  const from = params.get("from");
  const to = params.get("to");
  const g = params.get("g");
  const tz = params.get("tz");
  const customOk = from !== null && to !== null && isIsoDate(from) && isIsoDate(to);
  const preset: RangePreset = isPreset(range) && (range !== "custom" || customOk) ? range : "30d";
  return {
    range: preset,
    from: preset === "custom" ? from : null,
    to: preset === "custom" ? to : null,
    granularity: isGranularity(g) ? g : null,
    tz: tz && isValidTimeZone(tz) ? tz : DEFAULT_TZ,
  };
}

/** The query string of `controls`, without the values equal to their default (short URLs). */
export function controlsToSearch(controls: InsightsControls): string {
  const params = new URLSearchParams();
  if (controls.range !== "30d") params.set("range", controls.range);
  if (controls.range === "custom" && controls.from && controls.to) {
    params.set("from", controls.from);
    params.set("to", controls.to);
  }
  if (controls.granularity) params.set("g", controls.granularity);
  if (controls.tz !== DEFAULT_TZ) params.set("tz", controls.tz);
  const search = params.toString();
  return search ? `?${search}` : "";
}

/** Granularity used when the URL does not name one: about 10 to 90 points per chart. */
export function defaultGranularity(range: RangePreset, days: number): Granularity {
  if (range === "30d") return "day";
  if (range === "90d") return "week";
  if (range === "12m") return "month";
  return days <= 62 ? "day" : days <= 200 ? "week" : "month";
}

/**
 * Turns the controls into the dates sent to the backend, `today` being today's date in the
 * controls' zone. Presets end today (30 d and 90 d include today; 12 months starts the day after
 * the same date last year). The start moves back to the first day of its period and the end
 * forward to the last day of its period, but never past today, so every period but the current one
 * is whole and totals do not depend on how the backend cuts a period at the range's edges.
 */
export function resolveRange(controls: InsightsControls, today: string): ResolvedRange {
  let rawFrom: string;
  let rawTo: string;
  if (controls.range === "custom" && controls.from && controls.to) {
    [rawFrom, rawTo] = controls.from <= controls.to ? [controls.from, controls.to] : [controls.to, controls.from];
    if (rawTo > today) rawTo = today;
    if (rawFrom > rawTo) rawFrom = rawTo;
  } else if (controls.range === "90d") {
    [rawFrom, rawTo] = [addDays(today, -89), today];
  } else if (controls.range === "12m") {
    [rawFrom, rawTo] = [addDays(addMonths(today, -12), 1), today];
  } else {
    [rawFrom, rawTo] = [addDays(today, -29), today];
  }
  const granularity =
    controls.granularity ?? defaultGranularity(controls.range, daysBetween(rawFrom, rawTo) + 1);
  const aligned = alignRange(rawFrom, rawTo, granularity, today);
  return { ...aligned, granularity, tz: controls.tz, days: daysBetween(aligned.from, aligned.to) + 1 };
}

/**
 * [from, to] on whole periods of `granularity`: the start moves back to its period's first day, the
 * end forward to its period's last day but never past `latestEnd` (nor before `to`). When that
 * exceeds MAX_RANGE_DAYS, whole periods are dropped from the start.
 */
export function alignRange(
  from: string,
  to: string,
  granularity: Granularity,
  latestEnd: string,
): { from: string; to: string } {
  let start = periodStart(from, granularity);
  const wholeEnd = periodEnd(to, granularity);
  const end = wholeEnd <= latestEnd ? wholeEnd : latestEnd < to ? to : latestEnd;
  while (daysBetween(start, end) + 1 > MAX_RANGE_DAYS) start = nextPeriodStart(start, granularity);
  return { from: start, to: end };
}

/** The range of the same length that ends the day before `range` starts. */
export function previousRange(range: { from: string; to: string }): { from: string; to: string } {
  const days = daysBetween(range.from, range.to) + 1;
  return { from: addDays(range.from, -days), to: addDays(range.from, -1) };
}

/** `range` with its start moved back to the 1st of its month (for month ratios such as DAU/MAU). */
export function monthAlignedRange(range: { from: string; to: string }): { from: string; to: string } {
  return alignRange(range.from, range.to, "month", range.to);
}

// --- API route parameters (validated on the server before anything reaches Hasura) ---

const isoDate = z.string().refine(isIsoDate, "Expected a date YYYY-MM-DD");
const timeZone = z
  .string()
  .default(DEFAULT_TZ)
  .refine(isValidTimeZone, "Unknown time zone");

export const kpisParamsSchema = z.object({ tz: timeZone });

export const seriesParamsSchema = z
  .object({
    from: isoDate,
    to: isoDate,
    tz: timeZone,
    granularity: z.enum(GRANULARITIES as [Granularity, ...Granularity[]]),
  })
  .refine((p) => p.from <= p.to, { message: "from must not be after to", path: ["from"] })
  .refine((p) => daysBetween(p.from, p.to) + 1 <= MAX_RANGE_DAYS, {
    message: `The range is limited to ${MAX_RANGE_DAYS} days`,
    path: ["to"],
  });

export const plansParamsSchema = z.object({});

export const conversionParamsSchema = z
  .object({ from: isoDate, to: isoDate, tz: timeZone })
  .refine((p) => p.from <= p.to, { message: "from must not be after to", path: ["from"] })
  .refine((p) => daysBetween(p.from, p.to) + 1 <= MAX_RANGE_DAYS, {
    message: `The range is limited to ${MAX_RANGE_DAYS} days`,
    path: ["to"],
  });

/** Plan filter of the Audience section (URL `plan`); `all` sends no tier to the backend. */
export const AUDIENCE_PLANS = ["all", "free", "premium"] as const;
export type AudiencePlan = (typeof AUDIENCE_PLANS)[number];

export const audienceParamsSchema = z.object({ plan: z.enum(AUDIENCE_PLANS).default("all") });

/** Reads `plan` from a query string; anything missing or unknown is `all`. */
export function parseAudiencePlan(params: URLSearchParams): AudiencePlan {
  const plan = params.get("plan");
  return (AUDIENCE_PLANS as readonly (string | null)[]).includes(plan) ? (plan as AudiencePlan) : "all";
}

export type AudienceParams = z.infer<typeof audienceParamsSchema>;
export type KpisParams = z.infer<typeof kpisParamsSchema>;
export type SeriesParams = z.infer<typeof seriesParamsSchema>;
export type ConversionParams = z.infer<typeof conversionParamsSchema>;

/**
 * Validates a query string against `schema` (each key read once; empty values count as missing).
 * Returns the parsed value or a one-line error naming the first invalid parameter.
 */
export function parseQuery<T>(
  schema: z.ZodType<T>,
  params: URLSearchParams,
): { ok: true; value: T } | { ok: false; error: string } {
  const raw: Record<string, string> = {};
  for (const [key, value] of params) {
    if (value !== "" && !(key in raw)) raw[key] = value;
  }
  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, value: result.data };
  const issue = result.error.issues[0];
  const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  return { ok: false, error: `${where}${issue?.message ?? "Invalid parameters"}` };
}

/** The query string of a series request (the API route's input). */
export function seriesQuery(range: { from: string; to: string; tz: string; granularity: Granularity }): string {
  const params = new URLSearchParams({
    from: range.from,
    to: range.to,
    tz: range.tz,
    granularity: range.granularity,
  });
  return params.toString();
}

// --- Retention (cohort weeks and horizon, kept in the URL next to the shared controls) ---

export const RETENTION_DEFAULT_WEEKS = 12;
export const RETENTION_MAX_WEEKS = 52;
export const RETENTION_DEFAULT_HORIZON = 8;
export const RETENTION_MAX_HORIZON = 26;

export type RetentionControls = { weeks: number; horizon: number };

function boundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || !/^\d+$/.test(raw)) return fallback;
  const n = Number(raw);
  return n >= min && n <= max ? n : fallback;
}

/** Reads `weeks` and `horizon` from a query string; missing or out-of-bounds values fall back to the defaults. */
export function parseRetentionControls(params: URLSearchParams): RetentionControls {
  return {
    weeks: boundedInt(params.get("weeks"), RETENTION_DEFAULT_WEEKS, 1, RETENTION_MAX_WEEKS),
    horizon: boundedInt(params.get("horizon"), RETENTION_DEFAULT_HORIZON, 1, RETENTION_MAX_HORIZON),
  };
}

const boundedParam = (fallback: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/, "Expected a whole number")
    .transform(Number)
    .refine((n) => n >= 1 && n <= max, `Expected a number from 1 to ${max}`)
    .optional()
    .transform((n) => n ?? fallback);

export const retentionParamsSchema = z.object({
  weeks: boundedParam(RETENTION_DEFAULT_WEEKS, RETENTION_MAX_WEEKS),
  horizon: boundedParam(RETENTION_DEFAULT_HORIZON, RETENTION_MAX_HORIZON),
  tz: timeZone,
});

export type RetentionParams = z.infer<typeof retentionParamsSchema>;

/** The query string of a retention request (the API route's input). */
export function retentionQuery(params: { weeks: number; horizon: number; tz: string }): string {
  return new URLSearchParams({
    weeks: String(params.weeks),
    horizon: String(params.horizon),
    tz: params.tz,
  }).toString();
}

/** The query string of a conversion request. */
export function conversionQuery(range: { from: string; to: string; tz: string }): string {
  return new URLSearchParams({ from: range.from, to: range.to, tz: range.tz }).toString();
}
