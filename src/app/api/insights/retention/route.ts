import { retentionParamsSchema } from "@/lib/insights/params";
import { fetchStatsRetention } from "@/lib/insights/queries";
import { insightsGet } from "@/lib/insights/route";
import type { RetentionResponse } from "@/lib/insights/types";

/** GET /api/insights/retention?weeks=&horizon=&tz= → support_stats_retention */
export const GET = insightsGet(
  retentionParamsSchema,
  async (token, params): Promise<RetentionResponse> => ({ rows: await fetchStatsRetention(token, params) }),
  "Failed to load the retention cohorts",
);
