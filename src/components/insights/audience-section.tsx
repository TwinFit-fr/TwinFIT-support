"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { audienceBuckets, totalUsers, type AudienceBucket } from "@/lib/insights/audience";
import { todayIn } from "@/lib/insights/dates";
import { formatCount, formatPercent } from "@/lib/insights/format";
import { AUDIENCE_PLANS, DEFAULT_TZ, parseAudiencePlan, type AudiencePlan } from "@/lib/insights/params";
import type { AudienceDimension } from "@/lib/insights/types";
import { CategoryBarChart } from "./category-bar-chart";
import { ChartCard, type DataColumn } from "./chart-card";
import { Segmented } from "./insights-controls";
import { useStatsAudience } from "./use-insights-data";

const PLAN_LABELS: Record<AudiencePlan, string> = { all: "All users", free: "Free", premium: "Premium" };

const CARDS: { dimension: AudienceDimension; title: string; description: string; exportName: string }[] = [
  { dimension: "age_band", title: "Age", description: "Users per age band, from the date of birth in the profile (unknown when not given)", exportName: "audience-age" },
  { dimension: "gender", title: "Gender", description: "Users per gender as declared in the profile (unknown when empty)", exportName: "audience-gender" },
  { dimension: "sessions_per_week", title: "Declared sessions per week", description: "How many workouts a week users plan, as set in their profile (3 until they change it)", exportName: "audience-sessions-per-week" },
  { dimension: "timezone", title: "Time zone", description: "Users per time zone of the profile: the ten largest, the rest as other", exportName: "audience-time-zone" },
];

const COLUMNS: DataColumn<AudienceBucket>[] = [
  { header: "key", value: (b) => b.key, display: (b) => b.label },
  { header: "users", value: (b) => b.users, display: (b) => formatCount(b.users), numeric: true },
  { header: "share", value: (b) => Math.round(b.share * 1000) / 10, display: (b) => formatPercent(b.share), numeric: true },
];

/**
 * Insights → Audience: who the users are, aggregated (a snapshot of today, so no date range or
 * granularity). The backend merges buckets under 5 users into "other"; the page shows what it gets.
 */
export function AudienceSection() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const plan = parseAudiencePlan(new URLSearchParams(searchParams.toString()));

  function setPlan(next: AudiencePlan) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "all") params.delete("plan");
    else params.set("plan", next);
    const search = params.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  }

  const today = todayIn(DEFAULT_TZ);
  const { data, error, isValidating, mutate } = useStatsAudience(plan);
  const state = {
    loading: !data && !error,
    refreshing: isValidating && !!data,
    error: data ? null : (error ?? null),
    onRetry: () => void mutate(),
  };
  const buckets = useMemo(() => {
    const rows = data?.rows ?? [];
    return Object.fromEntries(CARDS.map((c) => [c.dimension, audienceBuckets(rows, c.dimension)])) as Record<AudienceDimension, AudienceBucket[]>;
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Segmented
          label="Plan"
          options={AUDIENCE_PLANS.map((id) => ({ id, label: PLAN_LABELS[id] }))}
          value={plan}
          onChange={setPlan}
        />
        <p className="text-xs text-zinc-500">
          Today&apos;s accounts, not a range. Plan is the effective plan now.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {CARDS.map((card) => {
          const own = buckets[card.dimension];
          const total = totalUsers(own);
          return (
            <ChartCard
              key={card.dimension}
              title={card.title}
              description={card.description}
              total={{ value: formatCount(total), label: "users shown" }}
              rows={own}
              columns={COLUMNS}
              exportName={`${card.exportName}-${plan}`}
              exportRange={{ from: today, to: today }}
              empty={total === 0 ? "No users in this group yet" : null}
              {...state}
            >
              <CategoryBarChart items={own.map((b) => ({ key: b.key, label: b.label, value: b.users, share: b.share }))} />
            </ChartCard>
          );
        })}
      </div>

      <p className="text-xs text-zinc-400">
        Counts come from the backend stats (no per-user rows reach the browser). Groups under 5 users are merged into
        &ldquo;Other&rdquo; by the backend, and dropped while still under 5, so totals can be a little below the user count.
      </p>
    </div>
  );
}
