import type { StatsRetentionRow } from "./types";

/** One cell of the cohort grid: a cohort at a week offset already reached. */
export type RetentionCell = { active: number; size: number; pct: number | null };

export type RetentionCohort = {
  cohort_week: string;
  size: number;
  /** Index = week offset; null where the offset is not reached yet (blank in the table). */
  cells: (RetentionCell | null)[];
};

export type RetentionGrid = { horizon: number; cohorts: RetentionCohort[] };

/** active / size, null for an empty cohort. */
export function retentionPercent(active: number, size: number): number | null {
  return size > 0 ? active / size : null;
}

/** Pivots the function's rows (cohort × offset) into one row per cohort, oldest first, offsets 0..horizon. */
export function buildRetentionGrid(rows: readonly StatsRetentionRow[], horizon: number): RetentionGrid {
  const byWeek = new Map<string, RetentionCohort>();
  for (const r of rows) {
    if (r.week_offset < 0 || r.week_offset > horizon) continue;
    let cohort = byWeek.get(r.cohort_week);
    if (!cohort) {
      cohort = { cohort_week: r.cohort_week, size: r.cohort_size, cells: Array<RetentionCell | null>(horizon + 1).fill(null) };
      byWeek.set(r.cohort_week, cohort);
    }
    cohort.size = Math.max(cohort.size, r.cohort_size);
    cohort.cells[r.week_offset] = {
      active: r.active_users,
      size: r.cohort_size,
      pct: retentionPercent(r.active_users, r.cohort_size),
    };
  }
  const cohorts = [...byWeek.values()].sort((a, b) => (a.cohort_week < b.cohort_week ? -1 : 1));
  return { horizon, cohorts };
}

/** Pooled retention at one offset: the sum of active users over the sum of cohort sizes, among cohorts that reached it. */
export function pooledRetention(grid: RetentionGrid, offset: number): number | null {
  let active = 0;
  let size = 0;
  for (const c of grid.cohorts) {
    const cell = c.cells[offset];
    if (cell) {
      active += cell.active;
      size += cell.size;
    }
  }
  return retentionPercent(active, size);
}

/** Mean of the per-cohort percentages at one offset (empty cohorts and unreached offsets skipped). */
export function meanRetention(grid: RetentionGrid, offset: number): number | null {
  const values = grid.cohorts.map((c) => c.cells[offset]?.pct).filter((v): v is number => v !== null && v !== undefined);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export type RetentionLinePoint = { period_start: string; size: number; week1: number | null; week4: number | null };

/** The week-1 and week-4 retention of each cohort, for the line chart (x = sign-up week). */
export function retentionLine(grid: RetentionGrid): RetentionLinePoint[] {
  return grid.cohorts.map((c) => ({
    period_start: c.cohort_week,
    size: c.size,
    week1: c.cells[1]?.pct ?? null,
    week4: c.cells[4]?.pct ?? null,
  }));
}

/** Sequential blue ramp (steps 100 to 700 of the design palette), light = low. */
export const HEAT_RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"] as const;

/** Scale top: the highest retention after the sign-up week (week 0 is clamped), at least 5%, rounded up to 5%. */
export function heatScaleMax(grid: RetentionGrid): number {
  let max = 0;
  for (const c of grid.cohorts) {
    for (let i = 1; i < c.cells.length; i++) {
      const pct = c.cells[i]?.pct;
      if (pct !== null && pct !== undefined && pct > max) max = pct;
    }
  }
  return Math.min(1, Math.max(0.05, Math.ceil(max * 20 - 1e-9) / 20));
}

/** Index of the ramp step for a share on a 0..max scale (null share = no colour). */
export function heatStep(pct: number | null, max: number): number | null {
  if (pct === null) return null;
  const t = Math.min(1, Math.max(0, pct / max));
  return Math.round(t * (HEAT_RAMP.length - 1));
}

/** White text on the dark half of the ramp, dark text on the light half (both clear 4.5:1). */
export function heatTextDark(step: number): boolean {
  return step <= 3;
}
