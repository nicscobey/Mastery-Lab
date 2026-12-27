"use client";

import { unstable_rethrow } from "next/navigation";
import { useCallback, useTransition as useReactTransition } from "react";
import { tell } from "@/app/ui/confirm";
import { NOT_REACHED } from "@/app/ui/reach";

/**
 * React's useTransition, for buttons that save. In React's own, a save that
 * throws (the connection dropped, the server failed) replaces the whole page,
 * and what was typed on it, with "This page didn't load". Here the page stays
 * and a pop-up says so. Going to another page (redirect, not found) still works.
 */
export function useTransition(): [boolean, (run: () => void | Promise<void>) => void] {
  const [pending, start] = useReactTransition();
  const run = useCallback(
    (work: () => void | Promise<void>) =>
      start(() => {
        const going = work();
        if (!(going instanceof Promise)) return;
        return going.catch((e: unknown) => {
          unstable_rethrow(e);
          console.error(e);
          void tell(NOT_REACHED);
        });
      }),
    [start],
  );
  return [pending, run];
}
