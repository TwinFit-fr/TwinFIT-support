import { NextResponse } from "next/server";
import { requireStaffToken } from "@/lib/api-auth";
import { listUsers } from "@/lib/support/queries";
import { parseUserListParams } from "@/lib/support/user-list";

export async function GET(request: Request) {
  try {
    const token = await requireStaffToken(request);
    const params = parseUserListParams(new URL(request.url).searchParams);
    return NextResponse.json(await listUsers(token, params));
  } catch (error) {
    if (error instanceof Response) return error;
    const message = error instanceof Error ? error.message : "User list failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
