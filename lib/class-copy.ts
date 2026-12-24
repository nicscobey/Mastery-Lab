import { formatSchoolYear } from "@/lib/school-year";

// "Copy in a past class" (docs/school-years-design.md §6): what can be copied,
// in what order it's offered, and what the page says.

export type CopyUnit = { id: string; title: string; items: number };
export type CopySource = { id: string; name: string; schoolYear: string; periods: string[]; items: number; units: CopyUnit[] };
export type LastCopy = { id: string; from: string; schoolYear: string; at: string; whole: boolean; withDates: boolean; units: number; items: number; dated: number; undated: number; news: number; one: boolean };

type Raw = Record<string, unknown>;
export function toCopyChoices(raw: unknown): { classes: CopySource[]; last: LastCopy | null } {
  const r = raw as { classes: Raw[]; last: Raw | null };
  const did = (r.last?.result ?? {}) as Raw;
  return {
    classes: r.classes.map((c) => ({
      id: String(c.id), name: String(c.name), schoolYear: String(c.school_year), periods: c.periods as string[], items: Number(c.items),
      units: (c.units as Raw[]).map((u) => ({ id: String(u.id), title: String(u.title), items: Number(u.items) })),
    })),
    last: r.last && {
      id: String(r.last.id), from: String(r.last.from), schoolYear: String(r.last.school_year), at: String(r.last.created_at), whole: r.last.whole === true, withDates: r.last.with_dates === true,
      units: Number(did.units ?? 0), items: Number(did.items ?? 0), dated: Number(did.dated ?? 0), undated: Number(did.undated ?? 0), news: Number(did.news ?? 0), one: Array.isArray(did.activity_ids),
    },
  };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The latest with this class's name first, then its older ones, then the rest, newest first. */
export function sortSources(list: CopySource[], name: string): CopySource[] {
  return [...list].sort((a, b) => Number(same(b.name, name)) - Number(same(a.name, name)) || b.schoolYear.localeCompare(a.schoolYear) || a.name.localeCompare(b.name));
}
export const things = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "thing" : "things"}`;
export const units = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;
export const sourceName = (c: Pick<CopySource, "name" | "schoolYear">) => `${c.name}, ${formatSchoolYear(c.schoolYear)}`;
export function sourceSays(c: CopySource, name: string, first: boolean): string {
  return [first && same(c.name, name) ? "Your latest one with this name" : null, `${units(c.units.length)}, ${things(c.items)}`].filter(Boolean).join(" · ");
}

/** A copy says what it did for two weeks, or until it's dismissed. */
export const COPY_NOTE_DAYS = 14;
export const showCopied = (c: LastCopy, now: Date) => now.getTime() - Date.parse(c.at) < COPY_NOTE_DAYS * 86_400_000;
export const copyKey = (id: string) => `copy:${id}`;

/** After the copy: what came, and what to do next. */
export function copiedText(c: LastCopy): string {
  if (c.one) return c.dated > 0 ? "It’s hidden from students until it opens on its new date. Check the date." : "Students don’t see it until you show it.";
  const parts = [c.units > 0 ? `${c.units === 1 ? "The unit is" : "Everything is"} hidden from students until you show it.` : "Students don’t see it until you show it."];
  if (c.dated > 0) parts.push(`Next, check the dates.${c.undated > 0 ? ` ${things(c.undated)} came without one.` : ""}`);
  else if (c.undated > 0) parts.push("The work has no dates yet.");
  if (c.news > 0) parts.push(`${c.news} class news ${c.news === 1 ? "post" : "posts"} came as drafts.`);
  return parts.join(" ");
}
