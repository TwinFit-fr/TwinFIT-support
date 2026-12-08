import { seriesParamsSchema } from "@/lib/insights/params";
import { fetchStatsSeries } from "@/lib/insights/queries";
import { insightsGet } from "@/lib/insights/route";
import type { SeriesResponse } from "@/lib/insights/types";

/** GET /api/insights/series?from=&to=&tz=&granularity= → support_stats_series */
export const GET = insightsGet(
  seriesParamsSchema,
  async (token, params): Promise<SeriesResponse> => ({ rows: await fetchStatsSeries(token, params) }),
  "Failed to load the user series",
);
