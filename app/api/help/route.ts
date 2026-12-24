import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getMyHelp } from "@/lib/help-data";

const noStore = { headers: { "cache-control": "no-store" } };

/** What the signed-in person sent with Help: read when they open it, so no page waits for it. */
export async function GET() {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "signed out" }, { status: 401, ...noStore });
  try {
    return NextResponse.json({ notes: await getMyHelp() }, noStore);
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, ...noStore });
  }
}
