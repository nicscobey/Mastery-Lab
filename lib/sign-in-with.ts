// Google and Microsoft sign-in (docs/observers-design.md). Each needs setting
// up once in Supabase first; until then its button isn't shown. Which ones
// are ready: NEXT_PUBLIC_SIGN_IN_WITH="google,azure" (azure is Microsoft).

export type SignInProvider = "google" | "azure";
export const PROVIDER_NAMES: Record<SignInProvider, string> = { google: "Google", azure: "Microsoft" };

export function signInProviders(setting: string | undefined = process.env.NEXT_PUBLIC_SIGN_IN_WITH): SignInProvider[] {
  const on = (setting ?? "").split(",").map((p) => p.trim().toLowerCase());
  return (["google", "azure"] as const).filter((p) => on.includes(p));
}
