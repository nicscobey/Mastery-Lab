/** What a zone's clocks add to UTC at a moment, in ms. */
function offsetAt(ms: number, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(ms)
      .map((x) => [x.type, Number(x.value)]),
  );
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The same time on the clock, `days` later: 11:59 PM stays 11:59 PM when the clocks change in between. */
export function daysLater(iso: string, days: number, timeZone: string): string {
  const from = Date.parse(iso);
  const plain = from + days * 86_400_000;
  const guess = plain + offsetAt(from, timeZone) - offsetAt(plain, timeZone);
  // A time the clocks skip (2:30 AM in spring) lands an hour later, as clocks do.
  return new Date(guess).toISOString();
}

/** The browser's own zone, the one its dates show in. */
export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
