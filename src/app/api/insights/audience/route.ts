import { audienceParamsSchema } from "@/lib/insights/params";
import { fetchStatsAudience } from "@/lib/insights/queries";
import { insightsGet } from "@/lib/insights/route";
import type { AudienceResponse } from "@/lib/insights/types";

/** GET /api/insights/audience?plan=all|free|premium → support_stats_audience */
export const GET = insightsGet(
  audienceParamsSchema,
  async (token, params): Promise<AudienceResponse> => ({ rows: await fetchStatsAudience(token, params) }),
  "Failed to load the audience",
);
