// The Supabase key in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is copied into the
// JavaScript every visitor downloads, so it must be the publishable one.
// With any other, what a signed-out visitor or the browser itself asks of the
// database is refused. next.config.ts runs this, so a build with the wrong
// one stops before anything is published.

/** Why this key can't be used as the public key, or null when it's fine. Never includes the key. */
export function publicKeyProblem(key: string | undefined): string | null {
  if (!key) return null; // lib/supabase/env.ts says which variable is missing
  const k = key.trim();
  const secret = k.startsWith("sb_secret_") || jwtRole(k) === "service_role";
  return secret
    ? "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a SECRET Supabase key, and this value is published to every visitor. " +
        "Put the publishable key there (Supabase > Project Settings > API Keys; it starts with sb_publishable_), " +
        "then delete the secret key in Supabase."
    : null;
}

/** The role inside an older, JWT-style key ("anon" or "service_role"). */
function jwtRole(key: string): string | null {
  const parts = key.split(".");
  if (parts.length !== 3) return null;
  try {
    const body = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role?: unknown };
    return typeof body.role === "string" ? body.role : null;
  } catch {
    return null;
  }
}
