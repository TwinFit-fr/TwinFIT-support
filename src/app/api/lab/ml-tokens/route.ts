import { NextResponse } from "next/server";
import { callStaffFunction, requireAdminToken } from "@/lib/api-auth";
import { readJsonBody } from "@/lib/api-body";
import { createMlTokenSchema, mlTokenErrorMessage, resolveExpiresAt } from "@/lib/lab/ml-tokens";

/**
 * Above the 30 s upstream timeout of `callStaffFunction`, so a create that times out still gets
 * its 504 answer ("the token may have been created") instead of the platform's.
 */
export const maxDuration = 60;

/** The create answer carries a secret: nothing on the way may keep a copy. */
const NO_STORE = { "Cache-Control": "no-store" };

/** Admin-only proxy to `admin-ml-token-list`. Staff receives 403 here, before the Function. */
export async function GET(request: Request) {
  try {
    const token = await requireAdminToken(request);
    const result = await callStaffFunction(token, "admin-ml-token-list", {});
    if (result.status !== 200) {
      return NextResponse.json(
        { error: mlTokenErrorMessage("list", result.status, result.body) },
        { status: result.status, headers: NO_STORE },
      );
    }
    return NextResponse.json(result.body, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    const message = error instanceof Error ? error.message : "Could not load the ML access tokens";
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}

/** Admin-only proxy to `admin-ml-token-create`: the answer holds the token, the only time it is shown. */
export async function POST(request: Request) {
  try {
    const token = await requireAdminToken(request);
    const body = await readJsonBody(request, createMlTokenSchema);
    const result = await callStaffFunction(token, "admin-ml-token-create", {
      // On this server's clock, close to the Function's: a preset of 365 days stays within its limit
      // even when the admin's clock runs ahead.
      expiresAt: resolveExpiresAt(body),
      // An empty note is sent as none.
      ...(body.note ? { note: body.note } : {}),
    });
    if (result.status !== 200) {
      return NextResponse.json(
        { error: mlTokenErrorMessage("create", result.status, result.body) },
        { status: result.status, headers: NO_STORE },
      );
    }
    return NextResponse.json(result.body, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof Error && error.name === "TimeoutError") {
      // The Function may have written the token before the answer was given up on.
      return NextResponse.json(
        {
          error:
            "The backend did not answer in time. The token may have been created: if it shows up in the list, " +
            "revoke it and create another (it cannot be shown).",
        },
        { status: 504, headers: NO_STORE },
      );
    }
    const message = error instanceof Error ? error.message : "Could not create the ML access token";
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}
