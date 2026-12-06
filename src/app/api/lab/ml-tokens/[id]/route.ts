import { NextResponse } from "next/server";
import { callStaffFunction, requireAdminToken } from "@/lib/api-auth";
import { mlTokenErrorMessage, mlTokenIdSchema } from "@/lib/lab/ml-tokens";

type Ctx = { params: Promise<{ id: string }> };

/** Admin-only proxy to `admin-ml-token-revoke`; it also ends every session of the ML service account. */
export async function DELETE(request: Request, context: Ctx) {
  try {
    const token = await requireAdminToken(request);
    const parsed = mlTokenIdSchema.safeParse((await context.params).id);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid token id" }, { status: 400 });
    }
    const result = await callStaffFunction(token, "admin-ml-token-revoke", { id: parsed.data });
    if (result.status !== 200) {
      return NextResponse.json(
        { error: mlTokenErrorMessage("revoke", result.status, result.body) },
        { status: result.status },
      );
    }
    return NextResponse.json(result.body);
  } catch (error) {
    if (error instanceof Response) return error;
    const message = error instanceof Error ? error.message : "Could not revoke the ML access token";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
