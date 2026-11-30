// Public Supabase configuration, read from .env.local.
// Only the URL and publishable key are used; never add a service-role key here.
//
// Each variable is referenced directly (not via process.env[name]) so Next.js
// can inline the NEXT_PUBLIC_ values into the browser bundle.

function required(name: string, value: string | undefined): string {
  if (!value) {
    // Report the variable name only — never its value.
    throw new Error(
      `Missing environment variable ${name}. Add it to .env.local and restart the dev server.`,
    );
  }
  return value;
}

export function getSupabaseEnv() {
  return {
    url: required(
      "NEXT_PUBLIC_SUPABASE_URL",
      process.env.NEXT_PUBLIC_SUPABASE_URL,
    ),
    publishableKey: required(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ),
  };
}
