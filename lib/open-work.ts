// Save changes (docs/ux-principles.md §5): once students can open the work, a
// teacher's edits wait on the page until they press Save changes. The pure
// part: what a waiting edit is, how it reads in "See changes", and who sees
// it after. The page is app/ui/save-changes.tsx; the database is migration
// 20270411120000.

export const OPEN_WORK_KINDS = ["test", "practice", "handin", "video", "resource", "syllabus", "notes"] as const;
export type OpenWorkKind = (typeof OPEN_WORK_KINDS)[number];

/** What the work is called in a sentence. */
export const WORK_NOUN: Record<OpenWorkKind, string> = {
  test: "assessment",
  practice: "practice",
  handin: "hand-in",
  video: "video",
  resource: "resource",
  syllabus: "syllabus",
  notes: "notes",
};

/** One line of "See changes": what it was and is now, or only `now` for something new. */
export type ChangeLine = {
  label: string;
  was?: string;
  now?: string;
  /** The question or skill it's about, for the tag on its row. */
  id?: string;
};

/**
 * One field's waiting change: what's sent to save it (`op` and `value`, see
 * lib/open-work-actions.ts), and how it reads. A list (an assessment's
 * questions, a practice's skills) is one edit with a line for each change, and
 * brings the list it was made on (`was`), so what another window added to it
 * since isn't taken off.
 */
export type HeldEdit = { key: string; op: string; value: unknown; was?: unknown; lines: ChangeLine[]; /** What it was made on has just been saved: its lines are to be worked out again. */ recount?: true };

export const LINE_LENGTH = 240;

export const countChanges = (edits: HeldEdit[]) => edits.reduce((n, e) => n + e.lines.length, 0);
/** "1 change", "3 changes". */
export const changesText = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;

export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The list with this field's change put in (last, so later edits win), or taken out when nothing differs any more. */
export function withEdit(edits: HeldEdit[], key: string, edit: HeldEdit | null): HeldEdit[] {
  const rest = edits.filter((e) => e.key !== key);
  return edit && edit.lines.length > 0 ? [...rest, edit] : rest;
}

const clip = (text: string) => (text.length > LINE_LENGTH ? `${text.slice(0, LINE_LENGTH - 1).trimEnd()}…` : text);

/** One field, before and after, short enough to read in a list. */
export function changeLine(label: string, was: string, now: string, id?: string): ChangeLine {
  const line: ChangeLine = { label, ...(id && { id }) };
  if (was.trim() === "") return { ...line, now: clip(now) };
  return { ...line, was: clip(was), now: now.trim() === "" ? "Nothing" : clip(now) };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The words in rich text (for reading in a list, never for showing as HTML). */
export function wordsOf(html: string): string {
  return html
    .replace(/<(br|\/p|\/h\d|\/li|\/tr|\/td|\/th|\/div|\/blockquote|\/pre)\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

const AROUND = 60;

/** Rich text, before and after. Long text shows only the part around the change. */
export function textChange(label: string, wasHtml: string, nowHtml: string): ChangeLine[] {
  if (wasHtml === nowHtml) return [];
  const was = wordsOf(wasHtml);
  const now = wordsOf(nowHtml);
  if (was === now) return [{ label, now: "Its formatting, pictures or links changed" }];
  if (was.length <= LINE_LENGTH && now.length <= LINE_LENGTH) return [changeLine(label, was, now)];
  let start = 0;
  while (start < was.length && start < now.length && was[start] === now[start]) start += 1;
  let end = 0;
  while (end < was.length - start && end < now.length - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end += 1;
  // From the start of a word, with a little of what's around it.
  const from = start <= AROUND ? 0 : was.lastIndexOf(" ", start - AROUND) + 1;
  const part = (text: string) => {
    const to = text.length - end + AROUND;
    const cut = text.slice(from, Math.min(text.length, Math.max(to, from), from + LINE_LENGTH));
    return `${from > 0 ? "…" : ""}${cut.trim()}${from + cut.length < text.length ? "…" : ""}`;
  };
  return [{ label, ...(was && { was: part(was) }), now: now ? part(now) : "Nothing" }];
}

export type ListEntry = {
  /** What stays the same when it moves or its details change. */
  id: string;
  /** "How many moles are in 45 g of water?" */
  name: string;
  /** What else can change on it: "2 points". */
  detail?: string;
};

/** An ordered list, before and after: added, removed, a detail changed, and the order once. */
export function listChanges(one: string, was: ListEntry[], now: ListEntry[]): ChangeLine[] {
  const before = new Map(was.map((x) => [x.id, x]));
  const after = new Set(now.map((x) => x.id));
  const lines: ChangeLine[] = [];
  now.forEach((x, i) => {
    const old = before.get(x.id);
    const label = `${one} ${i + 1}`;
    if (!old) lines.push({ label, id: x.id, now: clip(x.name) });
    else if (old.detail !== x.detail) lines.push({ label: `${label}: ${clip(x.name)}`, id: x.id, was: old.detail, now: x.detail });
  });
  was.forEach((x, i) => {
    if (!after.has(x.id)) lines.push({ label: `${one} ${i + 1}`, was: clip(x.name), now: "Removed" });
  });
  const kept = was.filter((x) => after.has(x.id)).map((x) => x.id);
  const order = now.filter((x) => before.has(x.id)).map((x) => x.id);
  if (kept.join() !== order.join()) lines.push({ label: "Order", now: `The ${one.toLowerCase()}s are in a new order` });
  return lines;
}

/** Whether a row in a held list is new, changed, or neither. */
export function rowTag(edit: HeldEdit | undefined, id: string): "New" | "Changed" | null {
  const line = edit?.lines.find((l) => l.id === id);
  return !line ? null : line.was === undefined ? "New" : "Changed";
}

/** "Periods 2 and 3 see this now." */
export function seenBy(labels: string[]): string {
  if (labels.length === 0) return "Students see this now.";
  const numbers = labels.map((l) => /^Period (\S+)$/i.exec(l)?.[1]);
  const names = numbers.every((n) => n !== undefined) ? (numbers as string[]) : labels;
  if (names.length === 1) return `${labels[0]} sees this now.`;
  const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names === labels ? "" : "Periods "}${list} see this now.`;
}

const DAY = 86_400_000;

/** "yesterday", "earlier today", "Mon, Jan 4" (the teacher's own days). */
export function sinceWhen(at: string, now: Date): string {
  const then = new Date(at);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(then)) / DAY);
  if (days <= 0) return "earlier today";
  if (days === 1) return "yesterday";
  return then.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(then.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}

const isLine = (l: unknown): l is ChangeLine => {
  const x = l as ChangeLine | null;
  return typeof x === "object" && x !== null && typeof x.label === "string" && [x.was, x.now, x.id].every((v) => v === undefined || typeof v === "string");
};

/** Kept edits as the database gave them back: anything else in there is dropped. */
export function readKept(raw: unknown): HeldEdit[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is HeldEdit =>
      typeof e === "object" && e !== null && typeof e.key === "string" && typeof e.op === "string" && "value" in e && Array.isArray(e.lines) && e.lines.length > 0 && e.lines.every(isLine),
  );
}

export type OpenPeriod = { opensAt: string; archived: boolean };

/** Open now (some live period has opened), or when it next does. */
export function whenOpen(periods: OpenPeriod[], now: number): { open: boolean; opensAt: string | null } {
  const times = periods.filter((p) => !p.archived).map((p) => p.opensAt).sort((a, b) => Date.parse(a) - Date.parse(b));
  if (times.length === 0) return { open: false, opensAt: null };
  return Date.parse(times[0]) <= now ? { open: true, opensAt: null } : { open: false, opensAt: times[0] };
}
