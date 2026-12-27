"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState as useReactActionState } from "react";
import { askConfirm } from "@/app/ui/confirm";

/**
 * React's useActionState, for a form a server action saves. In React's own, a
 * lost connection replaces the whole page, and the form with it, with "This
 * page didn't load". Here it asks, with the form still filled in behind it,
 * and Try again sends the same thing.
 */
export function useActionState<State, Payload = FormData>(
  action: (state: Awaited<State>, payload: Payload) => State | Promise<State>,
  initial: Awaited<State>,
): [Awaited<State>, (payload: Payload) => void, boolean] {
  return useReactActionState<State, Payload>(async (state, payload) => {
    for (;;) {
      try {
        return await action(state, payload);
      } catch (e) {
        unstable_rethrow(e);
        console.error(e);
        if (!(await askConfirm({ message: "Couldn’t reach STEMwise. Check your connection, then press Try again. Nothing here is saved yet.", action: "Try again" }))) return state;
      }
    }
  }, initial);
}
