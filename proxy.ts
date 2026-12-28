import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16 renamed middleware.ts to proxy.ts. Runs on the Node.js runtime.
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Run on all requests except static assets and image optimization. The labs' own files too:
    // a lab still has to load for a student whose sign-in ended, to ask them to sign in again.
    "/((?!_next/static|_next/image|favicon.ico|labs/.*\\.(?:json|glb)$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp3)$).*)",
  ],
};
