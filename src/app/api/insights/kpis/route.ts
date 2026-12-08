import { kpisParamsSchema } from "@/lib/insights/params";
import { fetchStatsKpis } from "@/lib/insights/queries";
import { insightsGet } from "@/lib/insights/route";
import type { KpisResponse } from "@/lib/insights/types";

/** GET /api/insights/kpis?tz= → support_stats_kpis */
export const GET = insightsGet(
  kpisParamsSchema,
  async (token, params): Promise<KpisResponse> => ({ kpis: await fetchStatsKpis(token, params) }),
  "Failed to load the user KPIs",
);
