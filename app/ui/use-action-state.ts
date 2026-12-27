"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState as useReactActionState, useRef } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { SENT_BEFORE } from "@/lib/sent-before";

const written = (form: FormData) => JSON.stringify([...form].map(([name, v]) => [name, typeof v === "string" ? v : [v.name, v.size]]));

/**
 * React's useActionState, for a form a server action saves. In React's own, a
 * lost connection replaces the whole page, and the form with it, with "This
 * page didn't load". Here it asks, with the form still filled in behind it,
 * and Try again sends the same thing.
 *
 * It may have been saved, with only the answer lost, so the same thing sent
 * again says so (lib/sent-before.ts): a form that makes something doesn't
 * make it twice.
 */
export function useActionState<State, Payload = FormData>(
  action: (state: Awaited<State>, payload: Payload) => State | Promise<State>,
  initial: Awaited<State>,
): [Awaited<State>, (payload: Payload) => void, boolean] {
  const unanswered = useRef(new Map<string, number>());
  return useReactActionState<State, Payload>(async (state, payload) => {
    const form = payload instanceof FormData ? payload : null;
    const sent = form && written(form);
    for (;;) {
      const start = Date.now();
      const first = sent ? unanswered.current.get(sent) : undefined;
      if (form && first !== undefined) form.set(SENT_BEFORE, String(start - first));
      try {
        const answer = await action(state, payload);
        unanswered.current.clear();
        return answer;
      } catch (e) {
        try {
          unstable_rethrow(e);
        } catch (going) {
          // Saved, and on its way to the next page.
          unanswered.current.clear();
          throw going;
        }
        console.error(e);
        if (sent) unanswered.current.set(sent, first ?? start);
        if (!(await askConfirm({ message: "Couldn’t reach STEMwise. Check your connection, then press Try again. What you typed is still here.", action: "Try again" }))) return state;
      }
    }
  }, initial);
}
