import { enumeratePeriods, periodEnd, periodStart, type Granularity } from "./dates.ts";
import type { StatsSeriesRow } from "./types.ts";

/** A series row with its period's last day and whether the range cuts it (the current period). */
export type FilledRow = StatsSeriesRow & { period_end: string; partial: boolean };

/**
 * One row per period of [from, to], in order. The backend already returns empty periods; a missing
 * one (or one outside the range) is filled here anyway, with zero counts and the previous period's
 * cumulative total, so a chart never skips a period nor shows one twice.
 */
export function fillSeries(
  rows: readonly StatsSeriesRow[],
  from: string,
  to: string,
  granularity: Granularity,
): FilledRow[] {
  const byPeriod = new Map<string, StatsSeriesRow>();
  for (const row of rows) byPeriod.set(periodStart(String(row.period_start).slice(0, 10), granularity), row);
  let cumulative = 0;
  return enumeratePeriods(from, to, granularity).map((start) => {
    const row = byPeriod.get(start);
    const end = periodEnd(start, granularity);
    if (row) cumulative = row.cumulative_users;
    return {
      period_start: start,
      period_end: end,
      partial: start < from || end > to,
      signups: row?.signups ?? 0,
      signups_verified: row?.signups_verified ?? 0,
      cumulative_users: cumulative,
      active_users: row?.active_users ?? 0,
      sessions: row?.sessions ?? 0,
      sets: row?.sets ?? 0,
      new_premium: row?.new_premium ?? 0,
    };
  });
}

export function sumOf<T>(rows: readonly T[], value: (row: T) => number): number {
  return rows.reduce((sum, row) => sum + value(row), 0);
}

/** Ratio, or null when the denominator is 0 (shown as "—", never as 0 or Infinity). */
export function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

/** Relative change from `previous` to `current` (0.25 = +25 %), null when there is no base. */
export function relativeChange(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}

/**
 * Mean daily active users of each period of `periods`, from the day rows that fall in it. Days
 * outside the day series (before its start) do not count, so a partial period averages the days
 * it has.
 */
export function averageDailyActive(
  periods: readonly { period_start: string; period_end: string }[],
  dayRows: readonly { period_start: string; active_users: number }[],
): (number | null)[] {
  return periods.map((p) => {
    const days = dayRows.filter((d) => d.period_start >= p.period_start && d.period_start <= p.period_end);
    return days.length ? sumOf(days, (d) => d.active_users) / days.length : null;
  });
}

export type StickinessPoint = {
  period_start: string;
  partial: boolean;
  avg_dau: number | null;
  mau: number;
  /** avg DAU / MAU, 0..1; null when nobody was active in the month. */
  stickiness: number | null;
};

/** DAU/MAU per month: the month's mean daily active users over its monthly active users. */
export function stickinessByMonth(
  monthRows: readonly FilledRow[],
  dayRows: readonly FilledRow[],
): StickinessPoint[] {
  const avg = averageDailyActive(monthRows, dayRows);
  return monthRows.map((m, i) => ({
    period_start: m.period_start,
    partial: m.partial,
    avg_dau: avg[i],
    mau: m.active_users,
    stickiness: avg[i] === null ? null : ratio(avg[i] as number, m.active_users),
  }));
}
