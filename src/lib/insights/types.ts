/**
 * Rows of the backend's staff stats functions (TwinFIT-backend, ticket CU-123m57f8yeg). Counts are
 * integers, never null. Each function has one API route under /api/insights/ that returns
 * `{ rows }` (or `{ kpis }` for the one-row function).
 */

/** `support_stats_kpis(p_tz)`: one row, "now" in the given zone. */
export type StatsKpis = {
  total_users: number;
  verified_users: number;
  disabled_users: number;
  new_users_7d: number;
  new_users_30d: number;
  active_users_1d: number;
  active_users_7d: number;
  active_users_30d: number;
  /** Effective tier premium now. */
  premium_users: number;
  as_of: string;
};

/** `support_stats_series(p_from, p_to, p_tz, p_granularity)`: one row per period, empty ones included. */
export type StatsSeriesRow = {
  period_start: string;
  signups: number;
  signups_verified: number;
  /** Accounts created before the period's end. */
  cumulative_users: number;
  /** Distinct users who started at least one session in the period. */
  active_users: number;
  sessions: number;
  sets: number;
  new_premium: number;
};

export type KpisResponse = { kpis: StatsKpis | null };
export type SeriesResponse = { rows: StatsSeriesRow[] };

/** `support_stats_retention(p_weeks, p_horizon, p_tz)`: one row per sign-up week and offset already reached. */
export type StatsRetentionRow = {
  /** Monday of the sign-up week. */
  cohort_week: string;
  /** Accounts created in that week (also on offset rows; 0 for an empty cohort). */
  cohort_size: number;
  /** Weeks after the sign-up week, 0..horizon. */
  week_offset: number;
  /** Of the cohort, users who started a session in week `cohort_week + week_offset`. */
  active_users: number;
};

export type RetentionResponse = { rows: StatsRetentionRow[] };

/** `support_stats_plans()`: users per bucket of a plan dimension (`tier`, `entitlement_source`, `play_state`, `play_auto_renewing`, `play_base_plan`). */
export type StatsPlanRow = { dimension: string; key: string; users: number };

/** `support_stats_conversion(p_from, p_to, p_tz)`: one row per sign-up month. */
export type StatsConversionRow = {
  cohort_month: string;
  signups: number;
  premium_now: number;
  /** Any premium entitlement or Play subscription, ever (equals `premium_now` when the backend cannot derive it). */
  ever_premium: number;
};

export type PlansResponse = { rows: StatsPlanRow[] };
export type ConversionResponse = { rows: StatsConversionRow[] };

/** `support_stats_audience(p_tier)`: users per bucket of one dimension; buckets under 5 users are merged into `other`. */
export type AudienceDimension = "gender" | "age_band" | "sessions_per_week" | "timezone";
export type StatsAudienceRow = { dimension: string; key: string; users: number };
export type AudienceResponse = { rows: StatsAudienceRow[] };
