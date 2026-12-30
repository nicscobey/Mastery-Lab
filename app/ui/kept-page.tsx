"use client";

import { Fragment, useLayoutEffect, useState, type ReactNode } from "react";

/**
 * The check of who is signed in (lib/whose-page.ts) compares `me`, whose page
 * it is. That's settled when the page opens, so everything pressed on it is
 * checked in the same way. Leaving the page, or loading it again, settles it
 * anew. Null: the page didn't say.
 */
export function useWhosePage(me: string | null): string | null {
  const [whose, setWhose] = useState(me);
  // Next keeps a page that was left, hidden, and can show it again.
  const [open, setOpen] = useState(true);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only shown again after being left; the first time it's true already
    setOpen(true);
    return () => setOpen(false);
  }, []);
  if (me !== null && whose !== me && (whose === null || !open)) {
    setWhose(me);
    return me;
  }
  return whose;
}

/** A student's page, as it was last drawn for the student whose it is. Each student's starts afresh. */
export function KeptPage(props: { /** Whose page this is. */ me: string; children: ReactNode }) {
  const whose = useWhosePage(props.me);
  const [theirs, setTheirs] = useState(props);
  if (props.me === whose && theirs !== props) setTheirs(props);
  return <Fragment key={whose}>{props.me === whose ? props.children : theirs.children}</Fragment>;
}
