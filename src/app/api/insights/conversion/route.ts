import { conversionParamsSchema } from "@/lib/insights/params";
import { fetchStatsConversion } from "@/lib/insights/queries";
import { insightsGet } from "@/lib/insights/route";
import type { ConversionResponse } from "@/lib/insights/types";

/** GET /api/insights/conversion?from=&to=&tz= → support_stats_conversion */
export const GET = insightsGet(
  conversionParamsSchema,
  async (token, params): Promise<ConversionResponse> => ({ rows: await fetchStatsConversion(token, params) }),
  "Failed to load the conversion stats",
);
