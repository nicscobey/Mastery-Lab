import { SignInWith } from "@/app/ui/sign-in-with";
import { signInProviders } from "@/lib/sign-in-with";

/** Google and Microsoft. Each goes back to an invitation in the address, if there is one. */
export function OtherWays() {
  const providers = signInProviders();
  if (providers.length === 0) return null;
  return (
    <>
      {providers.includes("google") && (
        <div className="space-y-2.5">
          <p className="font-semibold">Students and teachers</p>
          <SignInWith providers={["google"]} label="Sign in with your school account" main />
        </div>
      )}
      <div className="space-y-2.5 border-t border-itemline pt-4 first:border-0 first:pt-0">
        <p className="font-semibold">
          Observers <span className="font-normal text-slate-600">(following a student)</span>
        </p>
        <SignInWith providers={providers} />
      </div>
      <p className="text-slate-600">or with your email</p>
    </>
  );
}
