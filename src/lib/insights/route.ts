import { NextResponse } from "next/server";
import type { z } from "zod";
import { requireStaffToken } from "@/lib/api-auth";
import { statsFailure } from "./errors";
import { parseQuery } from "./params";

/**
 * The pattern of every /api/insights/ route: one GET per stats function, staff or admin only
 * (verified JWT), query parameters validated with `schema` (400 with the first error), then
 * `load` reads the function through `staffGql` with the caller's token. Responses are never cached.
 * A refusal of the function itself (`support_stats: …`, bad arguments) is a 400 with its reason.
 */
export function insightsGet<P, R>(
  schema: z.ZodType<P>,
  load: (token: string, params: P) => Promise<R>,
  failure: string,
) {
  return async function GET(request: Request): Promise<Response> {
    try {
      const token = await requireStaffToken(request);
      const parsed = parseQuery(schema, new URL(request.url).searchParams);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const body = await load(token, parsed.value);
      return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof Response) return error;
      const { status, error: message } = statsFailure(error instanceof Error ? error.message : failure);
      return NextResponse.json({ error: message }, { status });
    }
  };
}
