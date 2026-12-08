"use client";

import { useInBrowser } from "@/app/ui/local-time";
import { relativeDay } from "@/lib/student-labels";

/** "Today", "Yesterday", "6 days ago" in the viewer's own time zone (the server shows a placeholder). */
export function RelativeDay({ value, lowercase = false }: { value: string | null; lowercase?: boolean }) {
  const inBrowser = useInBrowser();
  if (!inBrowser) return <span>…</span>;
  const text = relativeDay(value, new Date());
  const shown = lowercase && /^(Today|Yesterday|Not yet)$/.test(text) ? text.toLowerCase() : text;
  return value ? <time dateTime={value}>{shown}</time> : <span>{shown}</span>;
}
