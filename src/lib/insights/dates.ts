/**
 * Calendar dates as `YYYY-MM-DD` strings (the `date` type of the stats functions). All arithmetic
 * is done in UTC on the calendar date, so it never depends on the browser's or server's zone; the
 * time zone only decides which date "today" is.
 */

export type Granularity = "day" | "week" | "month";

export const GRANULARITIES: readonly Granularity[] = ["day", "week", "month"];

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export function isIsoDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function toUtc(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromUtc(new Date(toUtc(date).getTime() + days * DAY_MS));
}

/** Adds calendar months; the day is clamped to the target month's length (31 Jan + 1 = 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const d = toUtc(date);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return fromUtc(target);
}

/** Days from `from` to `to` (0 when equal, negative when `to` is before `from`). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / DAY_MS);
}

/** First day of the period holding `date`: itself, the ISO week's Monday, or the 1st of the month. */
export function periodStart(date: string, granularity: Granularity): string {
  if (granularity === "day") return date;
  const d = toUtc(date);
  if (granularity === "week") return addDays(date, -((d.getUTCDay() + 6) % 7));
  return fromUtc(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
}

/** Last day of the period starting on (or holding) `date`. */
export function periodEnd(date: string, granularity: Granularity): string {
  const start = periodStart(date, granularity);
  if (granularity === "day") return start;
  if (granularity === "week") return addDays(start, 6);
  return addDays(addMonths(start, 1), -1);
}

export function nextPeriodStart(date: string, granularity: Granularity): string {
  return addDays(periodEnd(date, granularity), 1);
}

/** Start dates of every period that overlaps [from, to], in order. */
export function enumeratePeriods(from: string, to: string, granularity: Granularity): string[] {
  const periods: string[] = [];
  for (let p = periodStart(from, granularity); p <= to; p = nextPeriodStart(p, granularity)) {
    periods.push(p);
  }
  return periods;
}

/** Whether `tz` is an IANA zone the runtime knows (Postgres knows the same names). */
export function isValidTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Today's calendar date in `tz`. */
export function todayIn(tz: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Compact axis label: `8 Dec` for days and weeks, `Dec 26` for months. */
export function formatPeriodTick(start: string, granularity: Granularity): string {
  const d = toUtc(start);
  if (granularity === "month") {
    return `${MONTHS_SHORT[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
  }
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
}

/** Full label for tooltips and tables: `Tue 8 Dec 2026`, `Week of 7 Dec 2026`, `December 2026`. */
export function formatPeriodLabel(start: string, granularity: Granularity): string {
  const d = toUtc(start);
  const day = `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  if (granularity === "day") return `${WEEKDAYS[d.getUTCDay()]} ${day}`;
  if (granularity === "week") return `Week of ${day}`;
  return `${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** `8 Dec 2026` */
export function formatDate(date: string): string {
  const d = toUtc(date);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
