// Who gets a piece of work in a period, and different dates for some of them
// (docs/some-students-design.md): the shapes and the words, used by the
// planner, the assigned rows, Grades and a test's results. Pure, so it's
// tested on its own (lib/test/who.test.ts).

export type Kid = { id: string; name: string };
/** "except": everyone but `ids`. "only": just `ids`, keeping up with `groupId` if set. */
export type Who = { mode: "all" | "except" | "only"; ids: string[]; groupId: string | null };
/** Dates for some of them; null keeps the period's. */
export type OtherDates = { ids: string[]; opensAt: string | null; dueAt: string | null; locksAt: string | null };
/** A quick way to choose students: a list or group of theirs, or how they did on a test. */
export type WhoPick = { key: string; label: string; kind: "list" | "group" | "score"; groupId: string | null; ids: string[] };
export type WhoPeriod = { students: Kid[]; picks: WhoPick[] };
export type WhoData = { periods: Record<string, WhoPeriod>; assigned: Record<string, { who: Who; dates: OtherDates[] }> };

export const EVERYONE: Who = { mode: "all", ids: [], groupId: null };
export const NO_STUDENTS: WhoPeriod = { students: [], picks: [] };

export const students = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

/** "Ana", "Ana and Ben", "Ana, Ben and Cam". */
export function nameList(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Every name, or the first ones "and 12 more". */
export function shortNames(names: string[], most = 6): string {
  return names.length <= most + 1 ? nameList(names) : `${names.slice(0, most).join(", ")} and ${names.length - most} more`;
}

/** By last name, then first. */
export function byLastName(a: { name: string }, b: { name: string }): number {
  const last = (name: string) => name.trim().split(/\s+/).at(-1) ?? "";
  return last(a.name).localeCompare(last(b.name)) || a.name.localeCompare(b.name);
}

/** The students in the period who get it. */
export function whoGets(who: Who, kids: Kid[]): Kid[] {
  return who.mode === "all" ? kids : kids.filter((k) => who.ids.includes(k.id) === (who.mode === "only"));
}

/** Only students still in the period; nobody left to name means everyone. */
export function tidyWho(who: Who, kids: Kid[]): Who {
  const ids = kids.filter((k) => who.ids.includes(k.id)).map((k) => k.id);
  if (who.mode === "all" || (who.mode === "except" && ids.length === 0)) return EVERYONE;
  return { mode: who.mode, ids, groupId: who.mode === "only" ? who.groupId : null };
}

/** "Everyone" · "26 students, and anyone who joins later". */
export function whoWords(who: Who, kids: Kid[]): { main: string; sub: string } {
  const named = kids.filter((k) => who.ids.includes(k.id)).map((k) => k.name);
  if (who.mode === "all") return { main: "Everyone", sub: `${students(kids.length)}, and anyone who joins later` };
  if (who.mode === "except") return { main: `Everyone except ${named.length}`, sub: `Not ${shortNames(named)}` };
  return { main: `Only ${students(named.length)}`, sub: shortNames(named) };
}

/** What choosing it means, under the students in the pop-up. */
export function whoSentence(who: Who, kids: Kid[], period: string): string {
  const n = kids.length;
  const c = who.ids.length;
  if (who.mode === "all") return `${n === 1 ? "The one student gets" : `All ${students(n)} get`} it, and so does anyone who joins ${period} later.`;
  if (c === 0) return "";
  if (who.mode === "except") {
    const chosen = c === 1 ? "The student you chose won't see it, and it won't count for them." : `The ${students(c)} you chose won't see it, and it won't count for them.`;
    return `${students(n - c)} ${n - c === 1 ? "gets" : "get"} it, and so does anyone who joins ${period} later. ${chosen}`;
  }
  const others = n - c === 0 ? "" : `The other ${n - c === 1 ? "one" : n - c} won't see it. It never shows as missing or counts in their grade. `;
  return `${others}A student who joins later won't get it unless you add them.`;
}

/** The list or group these students are exactly, to offer keeping up with it. */
export function sameGroup(ids: string[], picks: WhoPick[]): WhoPick | null {
  const chosen = new Set(ids);
  return picks.find((p) => p.groupId !== null && p.ids.length > 0 && p.ids.length === chosen.size && p.ids.every((id) => chosen.has(id))) ?? null;
}

/** Work with a grade lock a student can have of their own. */
export const ownLock = (kind: string) => kind === "practice" || kind === "test";

/** Why these dates can't be used for some students; null when they can. `usual`: the period's. */
export function otherDatesProblem(d: Omit<OtherDates, "ids">, usual: { opensAt: string | null; dueAt: string | null }, kind: string, now: number): string | null {
  const at = (iso: string | null) => (iso ? Date.parse(iso) : null);
  const [opens, due, locks] = [at(d.opensAt), at(d.dueAt), at(d.locksAt)];
  if (opens === null && due === null && locks === null) return "Give them a different time to open or to be due.";
  if (kind === "test" && due === null && locks === null) return "Choose when it's due for them.";
  const start = opens ?? at(usual.opensAt);
  const end = due ?? locks ?? at(usual.dueAt);
  if (start !== null && end !== null && end <= start) return "It has to be due after it opens for them.";
  if (locks !== null && due !== null && locks < due) return "Their grade can't lock before it's due.";
  if (due !== null && due <= now) return "Their due time has passed.";
  const usualDue = at(usual.dueAt);
  if (kind !== "test" && due !== null && usualDue !== null && due < usualDue) return "Their due time has to be later than everyone else's.";
  if (kind !== "test" && due !== null && usualDue === null) return "Give the period a due time first.";
  return null;
}

/** A time that's the same as everyone's isn't one of their own. */
export function ownDates<T extends OtherDates>(d: T, usual: { opensAt: string | null; dueAt: string | null }, kind: string): T {
  const same = (a: string | null, b: string | null) => a !== null && b !== null && Date.parse(a) === Date.parse(b);
  return kind === "test" ? d : { ...d, opensAt: same(d.opensAt, usual.opensAt) ? null : d.opensAt, dueAt: same(d.dueAt, usual.dueAt) ? null : d.dueAt };
}

/** Who gets it, checked and cleaned as it comes in from the browser; null when it makes no sense. */
export function cleanWho(value: unknown, isId: (v: string) => boolean): Who | null {
  if (!value || typeof value !== "object") return null;
  const { mode, ids, groupId } = value as Record<string, unknown>;
  if (mode === "all") return EVERYONE;
  if ((mode !== "except" && mode !== "only") || !Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === "string" && isId(x))) return null;
  if (groupId !== null && groupId !== undefined && (typeof groupId !== "string" || !isId(groupId))) return null;
  return { mode, ids: [...new Set(ids as string[])], groupId: mode === "only" ? ((groupId as string | undefined) ?? null) : null };
}

/** A moment, as sent from the browser. */
export const isTime = (x: unknown): x is string => typeof x === "string" && x.length < 40 && !Number.isNaN(Date.parse(x));

export function cleanOtherDates(value: unknown, isId: (v: string) => boolean): OtherDates | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const time = (x: unknown) => x === null || isTime(x);
  if (!Array.isArray(v.ids) || v.ids.length === 0 || v.ids.length > 200 || !v.ids.every((x) => typeof x === "string" && isId(x))) return null;
  if (!time(v.opensAt) || !time(v.dueAt) || !time(v.locksAt)) return null;
  return { ids: [...new Set(v.ids as string[])], opensAt: v.opensAt as string | null, dueAt: v.dueAt as string | null, locksAt: v.locksAt as string | null };
}

/** Students with the same dates of their own, together. */
export function groupDates(rows: { id: string; opensAt: string | null; dueAt: string | null; locksAt: string | null }[]): OtherDates[] {
  const out = new Map<string, OtherDates>();
  const time = (iso: string | null) => (iso ? Date.parse(iso) : "");
  for (const r of rows) {
    if (!r.opensAt && !r.dueAt && !r.locksAt) continue;
    const key = [r.opensAt, r.dueAt, r.locksAt].map(time).join("|");
    const at = out.get(key);
    if (at) at.ids.push(r.id);
    else out.set(key, { ids: [r.id], opensAt: r.opensAt, dueAt: r.dueAt, locksAt: r.locksAt });
  }
  return [...out.values()];
}

/** Someone who has started, as the database counts it (work_started). */
export type Started = { student_id: string; name: string; answered: number | null; total: number | null; done: boolean; scored: boolean };

/** "Sam Lee has already answered 6 of 20 questions on the Unit 4 test." */
export function startedWords(s: Started, title: string): string {
  if (s.done) return `${s.name} has already finished ${title}.`;
  if (s.answered !== null && s.total) return `${s.name} has already answered ${s.answered} of ${s.total} ${s.total === 1 ? "question" : "questions"} on ${title}.`;
  return `${s.name} has already started ${title}.`;
}
