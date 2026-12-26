"use client";

import { useLayoutEffect } from "react";
import { COLOR_SCRIPT, paintSchool } from "@/lib/school-color";

/** Paints the page in the school's color; null goes back to STEMwise's. */
export function SchoolColor({ color }: { color: string | null }) {
  useLayoutEffect(() => paintSchool(color), [color]);
  return null;
}

/** STEMwise's own color, here only: the school's is still remembered for its pages. */
export function StemwiseColor() {
  useLayoutEffect(() => {
    document.adoptedStyleSheets = [];
  }, []);
  return null;
}

/** The color from last time, before the page is painted. */
export function SchoolColorFirst() {
  // On the server it runs; in the browser React only keeps it (Next's "Preventing flash" guide).
  return <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: COLOR_SCRIPT }} />;
}
