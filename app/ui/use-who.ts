"use client";

import { useEffect, useState } from "react";

/** Who was signed in. `password`: their account has one (not Google or Microsoft only). */
export type Who = { email: string; password: boolean };

/**
 * Who's signed in, read while the browser still knows, so that signing in
 * again on the same page (sign-in-again.tsx) asks for the password only.
 */
export function useWho(on: boolean): Who | null {
  const [who, setWho] = useState<Who | null>(null);
  useEffect(() => {
    if (!on) return;
    // Loaded after the page: a lab or a lesson has no other use for it.
    void import("@/lib/supabase/client")
      .then(({ createClient }) => createClient().auth.getSession())
      .then(({ data }) => {
        const u = data.session?.user;
        if (u?.email) setWho({ email: u.email, password: ((u.app_metadata.providers as string[] | undefined) ?? ["email"]).includes("email") });
      })
      .catch(() => {});
  }, [on]);
  return who;
}
