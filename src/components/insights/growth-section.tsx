"use client";

import { useMemo } from "react";
import type { Granularity } from "@/lib/insights/dates";
import { formatPeriodLabel } from "@/lib/insights/dates";
import { formatCount, formatDecimal, formatPercent } from "@/lib/insights/format";
import { monthAlignedRange, previousRange } from "@/lib/insights/params";
import {
  averageDailyActive,
  fillSeries,
  ratio,
  relativeChange,
  stickinessByMonth,
  sumOf,
  type FilledRow,
  type StickinessPoint,
} from "@/lib/insights/series";
import { ChartCard, type DataColumn } from "./chart-card";
import { SERIES_COLORS } from "./chart-theme";
import { InsightsControls } from "./insights-controls";
import { StatTile } from "./stat-tile";
import { TimeSeriesChart } from "./time-series-chart";
import { useInsightsControls } from "./use-insights-controls";
import { useStatsKpis, useStatsSeries } from "./use-insights-data";

const [BLUE, ORANGE] = SERIES_COLORS;

const PER: Record<Granularity, string> = { day: "day", week: "week", month: "month" };
const ACTIVE_TITLE: Record<Granularity, string> = {
  day: "Daily active users (DAU)",
  week: "Weekly active users (WAU)",
  month: "Monthly active users (MAU)",
};

type GrowthRow = FilledRow & { unverified: number; avg_dau: number | null; sessions_per_active: number | null };

function periodColumn<T extends { period_start: string }>(granularity: Granularity): DataColumn<T> {
  return {
    header: "period_start",
    value: (r) => r.period_start,
    display: (r) => formatPeriodLabel(r.period_start, granularity),
  };
}

function countColumn<T>(header: string, value: (row: T) => number | null): DataColumn<T> {
  return { header, value, display: (r) => formatCount(value(r)), numeric: true };
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h2 className="text-base font-semibold text-zinc-900">{title}</h2>
      <p className="text-xs text-zinc-500">{description}</p>
    </div>
  );
}

/** Insights → Growth: sign-ups, active users and workouts over the selected range. */
export function GrowthSection() {
  const { range } = useInsightsControls();
  const g = range.granularity;
  const monthRange = monthAlignedRange(range);
  const prevRange = previousRange(range);

  const kpis = useStatsKpis(range.tz);
  const main = useStatsSeries(range);
  // Day and month series from the 1st of the range's first month: daily averages and DAU/MAU.
  const daily = useStatsSeries({ ...monthRange, tz: range.tz, granularity: "day" });
  const monthly = useStatsSeries({ ...monthRange, tz: range.tz, granularity: "month" });
  const previous = useStatsSeries({ ...prevRange, tz: range.tz, granularity: "day" });

  const rows: GrowthRow[] = useMemo(() => {
    if (!main.data) return [];
    const filled = fillSeries(main.data.rows, range.from, range.to, g);
    const dayRows = daily.data ? fillSeries(daily.data.rows, range.from, range.to, "day") : [];
    const avg = g === "day" ? filled.map((r) => r.active_users) : averageDailyActive(filled, dayRows);
    return filled.map((r, i) => ({
      ...r,
      unverified: Math.max(0, r.signups - r.signups_verified),
      avg_dau: daily.data || g === "day" ? avg[i] : null,
      sessions_per_active: ratio(r.sessions, r.active_users),
    }));
  }, [main.data, daily.data, range.from, range.to, g]);

  const stickiness: StickinessPoint[] = useMemo(() => {
    if (!daily.data || !monthly.data) return [];
    return stickinessByMonth(
      fillSeries(monthly.data.rows, monthRange.from, monthRange.to, "month"),
      fillSeries(daily.data.rows, monthRange.from, monthRange.to, "day"),
    );
  }, [daily.data, monthly.data, monthRange.from, monthRange.to]);

  const exportRange = { from: range.from, to: range.to, granularity: g };
  const mainState = {
    loading: !main.data && !main.error,
    refreshing: main.isValidating && !!main.data,
    error: main.data ? null : (main.error ?? null),
    onRetry: () => void main.mutate(),
  };

  const signups = sumOf(rows, (r) => r.signups);
  const verified = sumOf(rows, (r) => r.signups_verified);
  const previousSignups = previous.data ? sumOf(previous.data.rows, (r) => r.signups) : null;
  const totalSessions = sumOf(rows, (r) => r.sessions);
  const totalSets = sumOf(rows, (r) => r.sets);
  const activeSum = sumOf(rows, (r) => r.active_users);
  const last = rows[rows.length - 1];
  const first = rows[0];
  const k = kpis.data?.kpis ?? null;
  const kpiLoading = !kpis.data && !kpis.error;
  const kpiError = !!kpis.error && !kpis.data;
  const stickinessValues = stickiness.map((p) => p.stickiness).filter((v): v is number => v !== null);

  return (
    <div className="space-y-6">
      <InsightsControls />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Total users"
          value={formatCount(k?.total_users)}
          hint={k ? `${formatCount(k.verified_users)} verified · ${formatCount(k.disabled_users)} disabled` : undefined}
          loading={kpiLoading}
          error={kpiError}
        />
        <StatTile
          label="New users in range"
          value={formatCount(signups)}
          change={previousSignups === null ? undefined : relativeChange(signups, previousSignups)}
          changeLabel={previousSignups === null ? undefined : `vs previous ${range.days} days (${formatCount(previousSignups)})`}
          hint={signups > 0 ? `${formatPercent(verified / signups)} verified` : undefined}
          loading={mainState.loading}
          error={!!mainState.error}
        />
        <StatTile
          label="Active users, last 7 days"
          value={formatCount(k?.active_users_7d)}
          hint={k ? `${formatCount(k.active_users_1d)} today` : undefined}
          loading={kpiLoading}
          error={kpiError}
        />
        <StatTile
          label="Active users, last 30 days"
          value={formatCount(k?.active_users_30d)}
          hint={k ? `DAU/MAU today ${formatPercent(ratio(k.active_users_1d, k.active_users_30d))}` : undefined}
          loading={kpiLoading}
          error={kpiError}
        />
      </div>

      <SectionHeading title="Sign-ups" description="Accounts created, by the date of creation in the selected time zone." />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="New users"
          description={`Accounts created per ${PER[g]}, by email verification today`}
          total={{ value: formatCount(signups), label: signups > 0 ? `in range · ${formatPercent(verified / signups)} verified` : "in range" }}
          rows={rows}
          columns={[
            periodColumn<GrowthRow>(g),
            countColumn<GrowthRow>("signups", (r) => r.signups),
            countColumn<GrowthRow>("verified", (r) => r.signups_verified),
            countColumn<GrowthRow>("not_verified", (r) => r.unverified),
          ]}
          exportName="new-users"
          exportRange={exportRange}
          empty={signups === 0 ? "No sign-ups in this range" : null}
          {...mainState}
        >
          <TimeSeriesChart
            rows={rows}
            granularity={g}
            series={[
              { id: "verified", label: "Verified", kind: "bar", color: BLUE, stackId: "signups", value: (r) => r.signups_verified },
              { id: "unverified", label: "Not verified", kind: "bar", color: ORANGE, stackId: "signups", value: (r) => r.unverified },
            ]}
            extraTooltip={(r) => [{ label: "Total", value: formatCount(r.signups) }]}
          />
        </ChartCard>

        <ChartCard
          title="Total users"
          description={`Accounts at the end of each ${PER[g]} (disabled included)`}
          total={
            last ? { value: formatCount(last.cumulative_users), label: "at the end of the range" } : undefined
          }
          rows={rows}
          columns={[periodColumn<GrowthRow>(g), countColumn<GrowthRow>("cumulative_users", (r) => r.cumulative_users)]}
          exportName="total-users"
          exportRange={exportRange}
          empty={last && last.cumulative_users === 0 ? "No accounts yet" : null}
          {...mainState}
        >
          <TimeSeriesChart
            rows={rows}
            granularity={g}
            series={[{ id: "cumulative", label: "Total users", kind: "area", color: BLUE, value: (r) => r.cumulative_users }]}
            extraTooltip={(r) => [{ label: "new in period", value: `+${formatCount(r.signups)}` }]}
          />
        </ChartCard>
      </div>

      <SectionHeading
        title="Active users"
        description="Users who started at least one workout session in the period (any end state)."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={ACTIVE_TITLE[g]}
          description={g === "day" ? "Distinct active users per day" : `Distinct active users per ${PER[g]}, and the mean of its daily active users`}
          total={{
            value: formatDecimal(rows.length ? Math.round((activeSum / rows.length) * 10) / 10 : null),
            label: `average per ${PER[g]}`,
          }}
          rows={rows}
          columns={[
            periodColumn<GrowthRow>(g),
            countColumn<GrowthRow>("active_users", (r) => r.active_users),
            ...(g === "day"
              ? []
              : [{ header: "avg_daily_active", value: (r: GrowthRow) => r.avg_dau, display: (r: GrowthRow) => formatDecimal(r.avg_dau), numeric: true }]),
          ]}
          exportName="active-users"
          exportRange={exportRange}
          empty={activeSum === 0 ? "No active users in this range" : null}
          {...mainState}
        >
          <TimeSeriesChart
            rows={rows}
            granularity={g}
            format={g === "day" ? formatCount : formatDecimal}
            series={
              g === "day"
                ? [{ id: "dau", label: "Daily active users", kind: "line", color: BLUE, value: (r) => r.active_users }]
                : [
                    { id: "active", label: g === "week" ? "Weekly active users" : "Monthly active users", kind: "line", color: BLUE, value: (r) => r.active_users },
                    { id: "avg-dau", label: "Average daily active users", kind: "line", color: ORANGE, value: (r) => r.avg_dau },
                  ]
            }
          />
        </ChartCard>

        <ChartCard
          title="Stickiness (DAU/MAU)"
          description="Mean daily active users of each month over its monthly active users"
          total={{
            value: formatPercent(stickinessValues.length ? sumOf(stickinessValues, (v) => v) / stickinessValues.length : null),
            label: "average of the months",
          }}
          rows={stickiness}
          columns={[
            periodColumn<StickinessPoint>("month"),
            { header: "avg_dau", value: (p) => p.avg_dau, display: (p) => formatDecimal(p.avg_dau), numeric: true },
            countColumn<StickinessPoint>("mau", (p) => p.mau),
            { header: "dau_mau", value: (p) => p.stickiness, display: (p) => formatPercent(p.stickiness), numeric: true },
          ]}
          exportName="stickiness"
          exportRange={{ from: monthRange.from, to: monthRange.to, granularity: "month" }}
          loading={(!daily.data && !daily.error) || (!monthly.data && !monthly.error)}
          refreshing={(daily.isValidating && !!daily.data) || (monthly.isValidating && !!monthly.data)}
          error={(daily.data ? null : daily.error) ?? (monthly.data ? null : monthly.error) ?? null}
          onRetry={() => {
            void daily.mutate();
            void monthly.mutate();
          }}
          empty={stickinessValues.length === 0 ? "No active users in this range" : null}
        >
          <TimeSeriesChart
            rows={stickiness}
            granularity="month"
            format={(v) => formatPercent(v)}
            tickFormat={(v) => formatPercent(v, 0)}
            allowDecimals
            series={[{ id: "stickiness", label: "DAU/MAU", kind: "line", color: BLUE, value: (p) => p.stickiness }]}
            extraTooltip={(p) => [
              { label: "average DAU", value: formatDecimal(p.avg_dau) },
              { label: "MAU", value: formatCount(p.mau) },
            ]}
          />
        </ChartCard>
      </div>

      <SectionHeading title="Workouts" description="Workout sessions started, and the sets logged in them, per period." />
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          title="Sessions"
          description={`Workout sessions started per ${PER[g]}`}
          total={{ value: formatCount(totalSessions), label: "in range" }}
          rows={rows}
          columns={[periodColumn<GrowthRow>(g), countColumn<GrowthRow>("sessions", (r) => r.sessions)]}
          exportName="sessions"
          exportRange={exportRange}
          empty={totalSessions === 0 ? "No workouts in this range" : null}
          {...mainState}
        >
          <TimeSeriesChart
            rows={rows}
            granularity={g}
            series={[{ id: "sessions", label: "Sessions", kind: "bar", color: BLUE, value: (r) => r.sessions }]}
          />
        </ChartCard>

        <ChartCard
          title="Sets"
          description={`Sets logged in the sessions started per ${PER[g]}`}
          total={{ value: formatCount(totalSets), label: "in range" }}
          rows={rows}
          columns={[periodColumn<GrowthRow>(g), countColumn<GrowthRow>("sets", (r) => r.sets)]}
          exportName="sets"
          exportRange={exportRange}
          empty={totalSets === 0 ? "No sets in this range" : null}
          {...mainState}
        >
          <TimeSeriesChart
            rows={rows}
            granularity={g}
            series={[{ id: "sets", label: "Sets", kind: "bar", color: BLUE, value: (r) => r.sets }]}
          />
        </ChartCard>

        <ChartCard
          title="Sessions per active user"
          description={`Sessions over active users, per ${PER[g]}`}
          total={{ value: formatDecimal(ratio(totalSessions, activeSum)), label: `per active user and ${PER[g]}` }}
          rows={rows}
          columns={[
            periodColumn<GrowthRow>(g),
            countColumn<GrowthRow>("sessions", (r) => r.sessions),
            countColumn<GrowthRow>("active_users", (r) => r.active_users),
            {
              header: "sessions_per_active_user",
              value: (r) => (r.sessions_per_active === null ? null : Math.round(r.sessions_per_active * 100) / 100),
              display: (r) => formatDecimal(r.sessions_per_active),
              numeric: true,
            },
          ]}
          exportName="sessions-per-active-user"
          exportRange={exportRange}
          empty={activeSum === 0 ? "No active users in this range" : null}
          {...mainState}
        >
          <TimeSeriesChart
            rows={rows}
            granularity={g}
            format={formatDecimal}
            tickFormat={(v) => formatDecimal(v)}
            allowDecimals
            series={[{ id: "spa", label: "Sessions per active user", kind: "line", color: BLUE, value: (r) => r.sessions_per_active }]}
          />
        </ChartCard>
      </div>

      {first && (
        <p className="text-xs text-zinc-400">
          Counts come from the backend stats (no per-user rows reach the browser), in {range.tz}.
          {k?.as_of ? ` KPIs as of ${new Date(k.as_of).toLocaleString("en-GB", { timeZone: range.tz })}.` : ""}
        </p>
      )}
    </div>
  );
}
