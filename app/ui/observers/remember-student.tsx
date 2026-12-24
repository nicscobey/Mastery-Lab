"use client";

import { useEffect, useRef } from "react";
import { LAST_STUDENT } from "@/lib/observers";

/** Home opens on the student looked at last, on this device. */
export function RememberStudent({ id }: { id: string }) {
  useEffect(() => {
    document.cookie = `${LAST_STUDENT}=${id}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [id]);
  return null;
}

/** At the end of the strip: brings the student on screen into sight in a long row. */
export function ShowCurrent({ id }: { id: string }) {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const row = here.current?.previousElementSibling;
    const on = row?.querySelector<HTMLElement>("[aria-current]")?.parentElement;
    if (row && on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [id]);
  return <span ref={here} hidden />;
}
