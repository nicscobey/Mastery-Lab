"use client";

import { useState } from "react";

/**
 * Next.js keeps a page you leave as it was, so what it shows from its own state
 * can be old when you come back (hidden on Units, still "Visible" here). When
 * the server's value changes, `take` gets the new one, unless the page is
 * `busy` saving its own.
 */
export function useFollow<T>(server: T, take: (value: T) => void, busy = false) {
  const now = JSON.stringify(server);
  const [seen, setSeen] = useState(now);
  if (now === seen) return;
  setSeen(now);
  if (!busy) take(server);
}

/** The same, for a list saved with what another window put in it: a change that comes while `busy` is shown after. */
export function useFollowAfter<T>(server: T, take: (value: T) => void, busy: boolean) {
  const now = JSON.stringify(server);
  const [seen, setSeen] = useState(now);
  if (busy || now === seen) return;
  setSeen(now);
  take(server);
}
