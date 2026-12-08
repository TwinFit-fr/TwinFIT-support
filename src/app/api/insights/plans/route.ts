import { plansParamsSchema } from "@/lib/insights/params";
import { fetchStatsPlans } from "@/lib/insights/queries";
import { insightsGet } from "@/lib/insights/route";
import type { PlansResponse } from "@/lib/insights/types";

/** GET /api/insights/plans → support_stats_plans */
export const GET = insightsGet(
  plansParamsSchema,
  async (token): Promise<PlansResponse> => ({ rows: await fetchStatsPlans(token) }),
  "Failed to load the plan stats",
);
