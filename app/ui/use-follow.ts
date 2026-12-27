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
