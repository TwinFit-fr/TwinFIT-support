"use client";

import { useMemo } from "react";
import { formatPeriodLabel } from "@/lib/insights/dates";
import { formatCount, formatPercent } from "@/lib/insights/format";
import { monthAlignedRange } from "@/lib/insights/params";
import {
  bucketsOf,
  conversionPoints,
  NO_ENTITLEMENT,
  PLAY_ACTIVE,
  overallConversion,
  totalOf,
  type Bucket,
  type ConversionPoint,
  type PlanDimension,
} from "@/lib/insights/plans";
import { fillSeries, sumOf, type FilledRow } from "@/lib/insights/series";
import { CategoryBarChart } from "./category-bar-chart";
import { ChartCard, type DataColumn } from "./chart-card";
import { SERIES_COLORS } from "./chart-theme";
import { InsightsControls } from "./insights-controls";
import { StatTile } from "./stat-tile";
import { TimeSeriesChart } from "./time-series-chart";
import { useInsightsControls } from "./use-insights-controls";
import { useStatsConversion, useStatsKpis, useStatsPlans, useStatsSeries } from "./use-insights-data";

const [BLUE, ORANGE] = SERIES_COLORS;

const PER = { day: "day", week: "week", month: "month" } as const;

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h2 className="text-base font-semibold text-zinc-900">{title}</h2>
      <p className="text-xs text-zinc-500">{description}</p>
    </div>
  );
}

const bucketColumns: DataColumn<Bucket>[] = [
  { header: "key", value: (b) => b.key, display: (b) => b.label },
  { header: "users", value: (b) => b.users, display: (b) => formatCount(b.users), numeric: true },
  {
    header: "share",
    value: (b) => (b.share === null ? null : Math.round(b.share * 1000) / 1000),
    display: (b) => formatPercent(b.share),
    numeric: true,
  },
];

/** Insights → Plans: users per plan now, Google Play subscriptions, new premium and conversion. */
export function PlansSection() {
  const { range } = useInsightsControls();
  const g = range.granularity;
  const monthRange = monthAlignedRange(range);

  const kpis = useStatsKpis(range.tz);
  const plans = useStatsPlans();
  const series = useStatsSeries(range);
  const conversion = useStatsConversion({ from: monthRange.from, to: monthRange.to, tz: range.tz });

  const state = (q: { data?: unknown; error?: Error; isValidating: boolean; mutate: () => unknown }) => ({
    loading: !q.data && !q.error,
    refreshing: q.isValidating && !!q.data,
    error: q.data ? null : (q.error ?? null),
    onRetry: () => void q.mutate(),
  });
  const plansState = state(plans);
  const seriesState = state(series);
  const conversionState = state(conversion);

  const planRows = plans.data?.rows;
  const buckets = useMemo(() => {
    const rows = planRows ?? [];
    const by = (d: PlanDimension) => bucketsOf(rows, d);
    return {
      tier: by("tier"),
      // Users without a live entitlement are the free bar of "Users per plan"; they would dwarf the sources here.
      source: bucketsOf(
        rows.filter((r) => !(r.dimension === "entitlement_source" && r.key === NO_ENTITLEMENT)),
        "entitlement_source",
      ),
      playState: by("play_state"),
      renew: by("play_auto_renewing"),
      basePlan: by("play_base_plan"),
    };
  }, [planRows]);

  const rows: FilledRow[] = useMemo(
    () => (series.data ? fillSeries(series.data.rows, range.from, range.to, g) : []),
    [series.data, range.from, range.to, g],
  );
  const points: ConversionPoint[] = useMemo(() => conversionPoints(conversion.data?.rows ?? []), [conversion.data]);

  const k = kpis.data?.kpis ?? null;
  const kpiLoading = !kpis.data && !kpis.error;
  const kpiError = !!kpis.error && !kpis.data;
  const totalUsers = totalOf(buckets.tier);
  const premiumNow = buckets.tier.find((b) => b.key === "premium");
  const premiumCount = premiumNow?.users ?? k?.premium_users ?? 0;
  const playTotal = totalOf(buckets.playState);
  const playActive = buckets.playState.find((b) => b.key === PLAY_ACTIVE)?.users ?? 0;
  const newPremium = sumOf(rows, (r) => r.new_premium);
  const overall = overallConversion(points);
  const exportRange = { from: range.from, to: range.to, granularity: g };
  const monthExport = { from: monthRange.from, to: monthRange.to, granularity: "month" };

  const tzNote = `Counts come from the backend stats (no per-user rows reach the browser), in ${range.tz}.`;

  return (
    <div className="space-y-6">
      <InsightsControls />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Premium users now"
          value={formatCount(k?.premium_users ?? (plans.data ? premiumCount : null))}
          hint={totalUsers > 0 ? `${formatPercent(premiumCount / totalUsers)} of ${formatCount(totalUsers)} users` : undefined}
          loading={kpiLoading && plansState.loading}
          error={kpiError && !!plansState.error}
        />
        <StatTile
          label="New premium in range"
          value={formatCount(newPremium)}
          hint="Entitlements that started in the range"
          loading={seriesState.loading}
          error={!!seriesState.error}
        />
        <StatTile
          label="Google Play subscriptions"
          value={formatCount(playTotal)}
          hint={playTotal > 0 ? `${formatCount(playActive)} active` : undefined}
          loading={plansState.loading}
          error={!!plansState.error}
        />
        <StatTile
          label="Premium share of the cohorts"
          value={formatPercent(overall.rate_now)}
          hint={overall.signups > 0 ? `${formatCount(overall.premium_now)} of ${formatCount(overall.signups)} sign-ups in range` : undefined}
          loading={conversionState.loading}
          error={!!conversionState.error}
        />
      </div>

      <SectionHeading title="Plans now" description="Where accounts stand today (effective tier and entitlements), whatever the selected range." />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Users per plan"
          description="Accounts by effective subscription tier, today"
          total={{ value: formatCount(totalUsers), label: "users" }}
          rows={buckets.tier}
          columns={bucketColumns}
          exportName="users-per-plan"
          exportRange={{ from: range.to, to: range.to }}
          empty={totalUsers === 0 ? "No accounts yet" : null}
          {...plansState}
        >
          <CategoryBarChart items={buckets.tier.map((b) => ({ key: b.key, label: b.label, value: b.users, share: b.share }))} />
        </ChartCard>

        <ChartCard
          title="Entitlements per source"
          description="Users whose plan comes from a live entitlement, by its source (Google Play or a Support grant)"
          total={{ value: formatCount(totalOf(buckets.source)), label: "users with an entitlement" }}
          rows={buckets.source}
          columns={bucketColumns}
          exportName="entitlements-per-source"
          exportRange={{ from: range.to, to: range.to }}
          empty={totalOf(buckets.source) === 0 ? "No entitlements" : null}
          {...plansState}
        >
          <CategoryBarChart items={buckets.source.map((b) => ({ key: b.key, label: b.label, value: b.users, share: b.share }))} />
        </ChartCard>
      </div>

      <SectionHeading title="Google Play subscriptions" description="The latest Play subscription of each user, today." />
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          title="Subscription state"
          description="Play state of each user's latest subscription: active, grace period, canceled but not expired, on hold, expired…"
          total={{ value: formatCount(playTotal), label: "subscriptions" }}
          rows={buckets.playState}
          columns={bucketColumns}
          exportName="play-subscription-state"
          exportRange={{ from: range.to, to: range.to }}
          empty={playTotal === 0 ? "No Play subscriptions" : null}
          {...plansState}
        >
          <CategoryBarChart unit="subscriptions" items={buckets.playState.map((b) => ({ key: b.key, label: b.label, value: b.users, share: b.share }))} />
        </ChartCard>

        <ChartCard
          title="Auto-renew"
          description="Whether the subscription renews by itself"
          total={{ value: formatPercent(buckets.renew.find((b) => b.key === "true")?.share ?? null, 0), label: "renew automatically" }}
          rows={buckets.renew}
          columns={bucketColumns}
          exportName="play-auto-renew"
          exportRange={{ from: range.to, to: range.to }}
          empty={totalOf(buckets.renew) === 0 ? "No Play subscriptions" : null}
          {...plansState}
        >
          <CategoryBarChart unit="subscriptions" items={buckets.renew.map((b) => ({ key: b.key, label: b.label, value: b.users, share: b.share }))} />
        </ChartCard>

        <ChartCard
          title="Base plan"
          description="Monthly or yearly"
          total={{ value: formatCount(totalOf(buckets.basePlan)), label: "subscriptions" }}
          rows={buckets.basePlan}
          columns={bucketColumns}
          exportName="play-base-plan"
          exportRange={{ from: range.to, to: range.to }}
          empty={totalOf(buckets.basePlan) === 0 ? "No Play subscriptions" : null}
          {...plansState}
        >
          <CategoryBarChart unit="subscriptions" items={buckets.basePlan.map((b) => ({ key: b.key, label: b.label, value: b.users, share: b.share }))} />
        </ChartCard>
      </div>

      <SectionHeading title="Over time" description="New premium per period, and the share of each sign-up month that became premium." />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="New premium"
          description={`Users whose premium entitlement started, per ${PER[g]}`}
          total={{ value: formatCount(newPremium), label: "in range" }}
          rows={rows}
          columns={[
            { header: "period_start", value: (r) => r.period_start, display: (r) => formatPeriodLabel(r.period_start, g) },
            { header: "new_premium", value: (r) => r.new_premium, display: (r) => formatCount(r.new_premium), numeric: true },
          ]}
          exportName="new-premium"
          exportRange={exportRange}
          empty={newPremium === 0 ? "No new premium in this range" : null}
          {...seriesState}
        >
          <TimeSeriesChart
            rows={rows}
            granularity={g}
            series={[{ id: "new-premium", label: "New premium", kind: "bar", color: BLUE, value: (r) => r.new_premium }]}
          />
        </ChartCard>

        <ChartCard
          title="Conversion by sign-up month"
          description="Share of the users who signed up in a month that are premium today (and that ever were)"
          total={{ value: formatPercent(overall.rate_now), label: "premium now · all cohorts in range" }}
          rows={points}
          columns={[
            { header: "cohort_month", value: (p) => p.period_start, display: (p) => formatPeriodLabel(p.period_start, "month") },
            { header: "signups", value: (p) => p.signups, display: (p) => formatCount(p.signups), numeric: true },
            { header: "premium_now", value: (p) => p.premium_now, display: (p) => formatCount(p.premium_now), numeric: true },
            { header: "ever_premium", value: (p) => p.ever_premium, display: (p) => formatCount(p.ever_premium), numeric: true },
            { header: "rate_now", value: (p) => (p.rate_now === null ? null : Math.round(p.rate_now * 10000) / 10000), display: (p) => formatPercent(p.rate_now), numeric: true },
            { header: "rate_ever", value: (p) => (p.rate_ever === null ? null : Math.round(p.rate_ever * 10000) / 10000), display: (p) => formatPercent(p.rate_ever), numeric: true },
          ]}
          exportName="conversion"
          exportRange={monthExport}
          empty={overall.signups === 0 ? "No sign-ups in this range" : null}
          {...conversionState}
        >
          <TimeSeriesChart
            rows={points}
            granularity="month"
            format={(v) => formatPercent(v)}
            tickFormat={(v) => formatPercent(v, 0)}
            allowDecimals
            series={[
              { id: "now", label: "Premium now", kind: "line", color: BLUE, value: (p) => p.rate_now },
              { id: "ever", label: "Ever premium", kind: "line", color: ORANGE, value: (p) => p.rate_ever },
            ]}
            extraTooltip={(p) => [{ label: "sign-ups", value: formatCount(p.signups) }]}
          />
        </ChartCard>
      </div>

      <p className="text-xs text-zinc-400">
        {tzNote} Plans and Play subscriptions show today&apos;s state; the range applies to new premium and conversion
        (whole sign-up months).
      </p>
    </div>
  );
}
