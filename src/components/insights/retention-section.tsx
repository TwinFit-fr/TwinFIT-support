"use client";

import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { formatCount, formatPercent } from "@/lib/insights/format";
import {
  RETENTION_DEFAULT_HORIZON,
  RETENTION_DEFAULT_WEEKS,
  RETENTION_MAX_HORIZON,
  RETENTION_MAX_WEEKS,
  parseRetentionControls,
} from "@/lib/insights/params";
import {
  buildRetentionGrid,
  pooledRetention,
  retentionLine,
  type RetentionCohort,
  type RetentionLinePoint,
} from "@/lib/insights/retention";
import { formatPeriodLabel } from "@/lib/insights/dates";
import { ChartCard, type DataColumn } from "./chart-card";
import { SERIES_COLORS } from "./chart-theme";
import { InsightsControls } from "./insights-controls";
import { RetentionHeatmap } from "./retention-heatmap";
import { TimeSeriesChart } from "./time-series-chart";
import { useInsightsControls } from "./use-insights-controls";
import { useStatsRetention } from "./use-insights-data";

const [BLUE, ORANGE] = SERIES_COLORS;

function NumberControl({
  label,
  value,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-zinc-600">
      {label}
      {/* key: a committed value (or the URL changing) resets the field's draft */}
      <input
        key={value}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        defaultValue={value}
        onBlur={(e) => commit(e.currentTarget, value, min, max, onCommit)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(e.currentTarget, value, min, max, onCommit);
        }}
        className="w-16 rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-800"
      />
      <span className="text-zinc-400">max {max}</span>
    </label>
  );
}

function commit(input: HTMLInputElement, current: number, min: number, max: number, onCommit: (v: number) => void) {
  const n = Math.round(Number(input.value));
  if (!Number.isFinite(n) || input.value === "") {
    input.value = String(current);
    return;
  }
  const clamped = Math.min(max, Math.max(min, n));
  input.value = String(clamped);
  if (clamped !== current) onCommit(clamped);
}

/** Insights → Retention: weekly sign-up cohorts, and the week-1 / week-4 retention over time. */
export function RetentionSection() {
  const { controls } = useInsightsControls();
  const search = useSearchParams().toString();
  const pathname = usePathname();
  const router = useRouter();
  const { weeks, horizon } = useMemo(() => parseRetentionControls(new URLSearchParams(search)), [search]);

  function setRetention(next: Partial<{ weeks: number; horizon: number }>) {
    const params = new URLSearchParams(search);
    const merged = { weeks, horizon, ...next };
    for (const [key, value, def] of [
      ["weeks", merged.weeks, RETENTION_DEFAULT_WEEKS],
      ["horizon", merged.horizon, RETENTION_DEFAULT_HORIZON],
    ] as const) {
      if (value === def) params.delete(key);
      else params.set(key, String(value));
    }
    const query = params.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false });
  }

  const res = useStatsRetention({ weeks, horizon, tz: controls.tz });
  const grid = useMemo(() => buildRetentionGrid(res.data?.rows ?? [], horizon), [res.data, horizon]);
  const line = useMemo(() => retentionLine(grid), [grid]);

  const state = {
    loading: !res.data && !res.error,
    refreshing: res.isValidating && !!res.data,
    error: res.data ? null : (res.error ?? null),
    onRetry: () => void res.mutate(),
  };

  const accounts = grid.cohorts.reduce((sum, c) => sum + c.size, 0);
  const week1 = pooledRetention(grid, 1);
  const week4 = pooledRetention(grid, 4);
  const first = grid.cohorts[0]?.cohort_week;
  const last = grid.cohorts[grid.cohorts.length - 1]?.cohort_week;
  const exportRange = { from: first ?? "", to: last ?? "", granularity: "week" };

  const gridColumns: DataColumn<RetentionCohort>[] = [
    { header: "cohort_week", value: (c) => c.cohort_week, display: (c) => formatPeriodLabel(c.cohort_week, "week") },
    { header: "cohort_size", value: (c) => c.size, display: (c) => formatCount(c.size), numeric: true },
    ...Array.from({ length: horizon + 1 }, (_, o): DataColumn<RetentionCohort> => ({
      header: `week_${o}`,
      value: (c) => {
        const pct = c.cells[o]?.pct;
        return pct === null || pct === undefined ? null : Math.round(pct * 1000) / 10;
      },
      display: (c) => {
        const cell = c.cells[o];
        return cell ? `${formatPercent(cell.pct)} (${formatCount(cell.active)})` : "";
      },
      numeric: true,
    })),
  ];

  const lineColumns: DataColumn<RetentionLinePoint>[] = [
    { header: "cohort_week", value: (p) => p.period_start, display: (p) => formatPeriodLabel(p.period_start, "week") },
    { header: "cohort_size", value: (p) => p.size, display: (p) => formatCount(p.size), numeric: true },
    { header: "week_1_pct", value: (p) => (p.week1 === null ? null : Math.round(p.week1 * 1000) / 10), display: (p) => formatPercent(p.week1), numeric: true },
    { header: "week_4_pct", value: (p) => (p.week4 === null ? null : Math.round(p.week4 * 1000) / 10), display: (p) => formatPercent(p.week4), numeric: true },
  ];

  const empty = grid.cohorts.length === 0 || accounts === 0 ? "No sign-ups in these weeks" : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <NumberControl label="Cohort weeks" value={weeks} min={1} max={RETENTION_MAX_WEEKS} onCommit={(n) => setRetention({ weeks: n })} />
        <NumberControl label="Weeks after sign-up" value={horizon} min={1} max={RETENTION_MAX_HORIZON} onCommit={(n) => setRetention({ horizon: n })} />
        <InsightsControls showGranularity={false} showRange={false} />
      </div>

      <ChartCard
        title="Retention by sign-up week"
        description="Share of each sign-up week's accounts that started at least one workout in each following week"
        total={{ value: formatPercent(week1), label: week1 === null ? "week-1 retention" : `average week-1 retention · ${formatPercent(week4)} at week 4` }}
        rows={grid.cohorts}
        columns={gridColumns}
        exportName="retention-cohorts"
        exportRange={exportRange}
        empty={empty}
        {...state}
      >
        <RetentionHeatmap grid={grid} />
      </ChartCard>

      <ChartCard
        title="Week-1 and week-4 retention"
        description="Retention of each sign-up week one and four weeks after its sign-up week"
        total={{ value: formatPercent(week4), label: week4 === null ? "week-4 retention" : `average week-4 retention · ${formatPercent(week1)} at week 1` }}
        rows={line}
        columns={lineColumns}
        exportName="retention-week-1-4"
        exportRange={exportRange}
        empty={empty}
        {...state}
      >
        <TimeSeriesChart
          rows={line}
          granularity="week"
          format={(v) => formatPercent(v)}
          tickFormat={(v) => formatPercent(v, 0)}
          allowDecimals
          series={[
            { id: "week1", label: "Week 1", kind: "line", color: BLUE, value: (p) => p.week1 },
            { id: "week4", label: "Week 4", kind: "line", color: ORANGE, value: (p) => p.week4 },
          ]}
          extraTooltip={(p) => [{ label: "cohort size", value: formatCount(p.size) }]}
        />
      </ChartCard>

      <p className="text-xs text-zinc-400">
        Cohorts are accounts by sign-up week (Monday start) in {controls.tz}; a user counts for a week when they started at least one
        workout session in it. Averages pool all cohorts that reached the week. Counts come from the backend stats; no per-user rows reach the browser.
      </p>
    </div>
  );
}
