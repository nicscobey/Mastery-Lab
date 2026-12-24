import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Destination of Supabase email links (sign-up confirmation) and of Google and
// Microsoft sign-in. Supports both
// link styles:
//   ?code=...                       PKCE (the default with @supabase/ssr)
//   ?token_hash=...&type=email      custom email templates
// The session cookies set here are added to the redirect response.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeNext(searchParams.get("next"));

  const supabase = await createClient();
  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
    // Google or Microsoft just showed that the address is theirs. True: the
    // account was made with a code for an address nobody had checked, so
    // anyone else signed in to it is out (docs/observers-design.md).
    if (ok && (await supabase.rpc("prove_my_email")).data === true) await supabase.auth.signOut({ scope: "others" });
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  }

  return NextResponse.redirect(new URL(ok ? next : "/auth/error", request.url));
}

// Only same-site relative paths, to prevent open redirects.
function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}
