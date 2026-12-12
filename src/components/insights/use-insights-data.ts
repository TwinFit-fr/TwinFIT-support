"use client";

import { useStaffSWR } from "@/hooks/use-staff-fetch";
import type { Granularity } from "@/lib/insights/dates";
import type { AudiencePlan } from "@/lib/insights/params";
import { conversionQuery, retentionQuery, seriesQuery } from "@/lib/insights/params";
import type {
  AudienceResponse,
  ConversionResponse,
  KpisResponse,
  PlansResponse,
  RetentionResponse,
  SeriesResponse,
} from "@/lib/insights/types";

/** `support_stats_kpis` in `tz`, through GET /api/insights/kpis. */
export function useStatsKpis(tz: string) {
  return useStaffSWR<KpisResponse>(`/api/insights/kpis?${new URLSearchParams({ tz })}`);
}

/** `support_stats_series` for one range and granularity, through GET /api/insights/series. */
export function useStatsSeries(range: { from: string; to: string; tz: string; granularity: Granularity }) {
  return useStaffSWR<SeriesResponse>(`/api/insights/series?${seriesQuery(range)}`);
}

/** `support_stats_retention` for the last `weeks` sign-up weeks, through GET /api/insights/retention. */
export function useStatsRetention(params: { weeks: number; horizon: number; tz: string }) {
  return useStaffSWR<RetentionResponse>(`/api/insights/retention?${retentionQuery(params)}`);
}

/** `support_stats_plans`, through GET /api/insights/plans (no arguments: the state now). */
export function useStatsPlans() {
  return useStaffSWR<PlansResponse>("/api/insights/plans");
}

/** `support_stats_conversion` for the sign-up months of a range, through GET /api/insights/conversion. */
export function useStatsConversion(range: { from: string; to: string; tz: string }) {
  return useStaffSWR<ConversionResponse>(`/api/insights/conversion?${conversionQuery(range)}`);
}

/** `support_stats_audience` for one plan filter, through GET /api/insights/audience. */
export function useStatsAudience(plan: AudiencePlan) {
  return useStaffSWR<AudienceResponse>(`/api/insights/audience?${new URLSearchParams({ plan })}`);
}
