import { gql } from "@/lib/gql";
import { staffGql } from "@/lib/staff-gql";
import type { AudienceParams, ConversionParams, KpisParams, RetentionParams, SeriesParams } from "./params";
import type { StatsAudienceRow, StatsConversionRow, StatsKpis, StatsPlanRow, StatsRetentionRow, StatsSeriesRow } from "./types";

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

export async function fetchStatsRetention(token: string, params: RetentionParams): Promise<StatsRetentionRow[]> {
  const data = await staffGql<{ support_stats_retention: StatsRetentionRow[] }>(
    token,
    gql`query SupportInsightsRetention($weeks: Int!, $horizon: Int!, $tz: String!) {
      support_stats_retention(
        args: { p_weeks: $weeks, p_horizon: $horizon, p_tz: $tz }
        order_by: [{ cohort_week: asc }, { week_offset: asc }]
      ) {
        cohort_week
        cohort_size
        week_offset
        active_users
      }
    }`,
    { weeks: params.weeks, horizon: params.horizon, tz: params.tz },
  );
  return data.support_stats_retention ?? [];
}

export async function fetchStatsPlans(token: string): Promise<StatsPlanRow[]> {
  const data = await staffGql<{ support_stats_plans: StatsPlanRow[] }>(
    token,
    gql`query SupportInsightsPlans {
      support_stats_plans {
        dimension
        key
        users
      }
    }`,
  );
  return data.support_stats_plans ?? [];
}

export async function fetchStatsConversion(token: string, params: ConversionParams): Promise<StatsConversionRow[]> {
  const data = await staffGql<{ support_stats_conversion: StatsConversionRow[] }>(
    token,
    gql`query SupportInsightsConversion($from: date!, $to: date!, $tz: String!) {
      support_stats_conversion(
        args: { p_from: $from, p_to: $to, p_tz: $tz }
        order_by: { cohort_month: asc }
      ) {
        cohort_month
        signups
        premium_now
        ever_premium
      }
    }`,
    { from: params.from, to: params.to, tz: params.tz },
  );
  return data.support_stats_conversion ?? [];
}

export async function fetchStatsAudience(token: string, params: AudienceParams): Promise<StatsAudienceRow[]> {
  const data = await staffGql<{ support_stats_audience: StatsAudienceRow[] }>(
    token,
    gql`query SupportInsightsAudience($tier: String) {
      support_stats_audience(args: { p_tier: $tier }) {
        dimension
        key
        users
      }
    }`,
    { tier: params.plan === "all" ? null : params.plan },
  );
  return data.support_stats_audience ?? [];
}
