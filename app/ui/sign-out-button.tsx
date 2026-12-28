"use client";

import { useTransition } from "@/app/ui/use-transition";
import { forgetWay } from "@/app/ui/way";
import { signOut } from "@/lib/auth-actions";

/**
 * Signs out, then loads /login with a full page load. A client-side
 * navigation would keep previously visited pages (and their form state)
 * mounted in the background; a full load discards them, which matters on
 * shared classroom computers.
 */
export function SignOutButton({ className = "" }: { className?: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      aria-busy={pending}
      onClick={() =>
        startTransition(async () => {
          await signOut();
          forgetWay();
          // Deliberately not router.push: see the comment above and
          // node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.href = "/login";
        })
      }
      className={`text-sm font-medium ${className}`}
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
