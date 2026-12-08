"use client";

import { useStaffSWR } from "@/hooks/use-staff-fetch";
import type { Granularity } from "@/lib/insights/dates";
import { seriesQuery } from "@/lib/insights/params";
import type { KpisResponse, SeriesResponse } from "@/lib/insights/types";

/** `support_stats_kpis` in `tz`, through GET /api/insights/kpis. */
export function useStatsKpis(tz: string) {
  return useStaffSWR<KpisResponse>(`/api/insights/kpis?${new URLSearchParams({ tz })}`);
}

/** `support_stats_series` for one range and granularity, through GET /api/insights/series. */
export function useStatsSeries(range: { from: string; to: string; tz: string; granularity: Granularity }) {
  return useStaffSWR<SeriesResponse>(`/api/insights/series?${seriesQuery(range)}`);
}
