import { gql } from "@/lib/gql";
import { staffGql } from "@/lib/staff-gql";
import type { KpisParams, SeriesParams } from "./params";
import type { StatsKpis, StatsSeriesRow } from "./types";

/**
 * Server-side reads of the backend's staff stats functions (documented in TwinFIT-backend's
 * DATABASE_CONTRACT), one helper per function, called by the matching /api/insights/ route.
 * Each document is a fixed, named operation, listed in graphql-manifest/support-current.json.
 */

export async function fetchStatsKpis(token: string, params: KpisParams): Promise<StatsKpis | null> {
  const data = await staffGql<{ support_stats_kpis: StatsKpis[] }>(
    token,
    gql`query SupportInsightsKpis($tz: String!) {
      support_stats_kpis(args: { p_tz: $tz }) {
        total_users
        verified_users
        disabled_users
        new_users_7d
        new_users_30d
        active_users_1d
        active_users_7d
        active_users_30d
        premium_users
        as_of
      }
    }`,
    { tz: params.tz },
  );
  return data.support_stats_kpis?.[0] ?? null;
}

export async function fetchStatsSeries(token: string, params: SeriesParams): Promise<StatsSeriesRow[]> {
  const data = await staffGql<{ support_stats_series: StatsSeriesRow[] }>(
    token,
    gql`query SupportInsightsSeries($from: date!, $to: date!, $tz: String!, $granularity: String!) {
      support_stats_series(
        args: { p_from: $from, p_to: $to, p_tz: $tz, p_granularity: $granularity }
        order_by: { period_start: asc }
      ) {
        period_start
        signups
        signups_verified
        cumulative_users
        active_users
        sessions
        sets
        new_premium
      }
    }`,
    { from: params.from, to: params.to, tz: params.tz, granularity: params.granularity },
  );
  return data.support_stats_series ?? [];
}
