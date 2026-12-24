"use client";

import { useNow } from "@/app/ui/use-now";
import { clock, greeting, minutesAgo, sameDay, waitingText } from "@/lib/home-items";

// Words about time on Home, in the viewer's own time zone. Before the browser
// knows it, they hold their place unseen.

const Held = ({ children }: { children: string }) => (
  <span className="invisible" aria-hidden="true">
    {children}
  </span>
);

/** "waiting 5 days". */
export function Waiting({ since }: { since: string }) {
  const now = useNow();
  return now ? <span>{waitingText(since, now)}</span> : <Held>waiting 5 days</Held>;
}

/** "4 minutes ago". */
export function MinutesAgo({ at }: { at: string }) {
  const now = useNow();
  return now ? <time dateTime={at}>{minutesAgo(at, now.getTime())}</time> : <Held>4 minutes ago</Held>;
}

/** "today, 7:40 AM", "yesterday, 3:15 PM", "Thu, Nov 12". */
export function PostedAt({ at }: { at: string }) {
  const now = useNow();
  if (!now) return <Held>today, 7:40 AM</Held>;
  return <time dateTime={at}>{postedText(at, now)}</time>;
}

export function postedText(at: string, now: Date): string {
  if (sameDay(at, now)) return `today, ${clock(at)}`;
  if (sameDay(at, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return `yesterday, ${clock(at)}`;
  const d = new Date(at);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}

/** "closes at 9:45 AM", "closes Fri, Nov 20", "open until you close it". */
export function Closes({ at }: { at: string | null }) {
  const now = useNow();
  if (!at) return "open until you close it";
  if (!now) return <Held>closes at 9:45 AM</Held>;
  const past = Date.parse(at) <= now.getTime();
  if (sameDay(at, now)) return `${past ? "closed" : "closes"} at ${clock(at)}`;
  return `${past ? "closed" : "closes"} ${new Date(at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`;
}

/** The page's name on the teacher's Home: "Good morning, Ms. Rivera". */
export function Greeting({ name }: { name: string }) {
  const now = useNow();
  return (
    <h1 className="page-title">
      {now ? greeting(now) : <Held>Good morning</Held>}, {name}
    </h1>
  );
}

export const longDay = (now: Date) => now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

/** "Tuesday, November 17". */
export function Today() {
  const now = useNow();
  return now ? longDay(now) : <Held>Tuesday, November 17</Held>;
}
