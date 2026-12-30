import { NextResponse } from "next/server";
import { getWaiting } from "@/lib/waiting";

// Home asks again who is waiting to be let back into a quiz or test
// (app/ui/waiting-to-get-in.tsx). A Route Handler, so it never waits behind
// the page's buttons. The database checks who is asking.
export async function GET() {
  const waiting = await getWaiting();
  return waiting
    ? NextResponse.json(waiting, { headers: { "cache-control": "no-store" } })
    : NextResponse.json({ error: "rejected" }, { status: 403, headers: { "cache-control": "no-store" } });
}
