import { textChange, type ChangeLine } from "@/lib/open-work";
import { emptyFills, richToPlain, sanitizeRich } from "@/lib/rich-text-levels";

// Notes made in STEMwise (docs/made-notes-design.md): slides a teacher writes
// here, and the handout and answer key that make themselves from them.
// Pure: used by the screens and the server, and unit-tested in
// lib/test/made-notes.test.ts.

export type SlideKind = "notes" | "question" | "activity";
export const SLIDE_KINDS: { id: SlideKind; label: string; about: string }[] = [
  { id: "notes", label: "Notes", about: "Words, pictures and tables. Any word can be a blank for students to fill in." },
  { id: "question", label: "Question for the class", about: "Students think or talk first. The answer stays covered until you press Next." },
  { id: "activity", label: "Activity", about: "Something to do together. It’s only on the screen, unless you tick “On the handout”." },
];

/** A slide as its teacher edits it. */
export type Slide = {
  id: string;
  kind: SlideKind;
  /** The heading it comes under on the handout. */
  section: string;
  title: string;
  html: string;
  /** For a question. */
  answer: string;
  onHandout: boolean;
  /** Only the teacher sees these. */
  teaching: string;
};
export type SlideChange = Partial<Omit<Slide, "id" | "kind">>;

/** A slide as the handout or the answer key has it. */
export type HandoutPart = Pick<Slide, "id" | "kind" | "section" | "title" | "html" | "answer">;

/** What a student typed on the handout, by slide. */
export type Writing = Record<string, { fills: string[]; written: string }>;

export const SLIDES_MAX = 100;
export const SLIDE_TITLE_MAX = 300;
export const SECTION_MAX = 200;
export const TEACHING_MAX = 5_000;
export const SLIDE_MAX_LENGTH = 60_000;
const ANSWER_MAX_LENGTH = 20_000;

export type SlideRow = { id: string; position: number; kind: SlideKind; section: string; title: string; body_html: string; answer_html: string; on_handout: boolean; teaching: string };
export const SLIDE_COLUMNS = "id, position, kind, section, title, body_html, answer_html, on_handout, teaching";
export const toSlides = (rows: SlideRow[] | null | undefined): Slide[] =>
  [...(rows ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((r) => ({ id: r.id, kind: r.kind, section: r.section, title: r.title, html: r.body_html, answer: r.answer_html, onHandout: r.on_handout, teaching: r.teaching }));

/** A change as the database takes it, checked. The handout's copy without its words is made here, on the server. */
export function slideForDatabase(change: unknown): { value: Record<string, unknown> } | { error: string } {
  if (!change || typeof change !== "object") return { error: "Something on this page is out of date. Reload the page and try again." };
  const c = change as Record<string, unknown>;
  const text = (key: string) => (typeof c[key] === "string" ? (c[key] as string) : undefined);
  const value: Record<string, unknown> = {};
  const [title, section, teaching, html, answer] = ["title", "section", "teaching", "html", "answer"].map(text);
  if (title !== undefined) {
    if (title.trim().length > SLIDE_TITLE_MAX) return { error: `Keep a slide’s title to ${SLIDE_TITLE_MAX} letters or fewer.` };
    value.title = title.trim();
  }
  if (section !== undefined) {
    if (section.trim().length > SECTION_MAX) return { error: `Keep a section’s name to ${SECTION_MAX} letters or fewer.` };
    value.section = section.trim();
  }
  if (teaching !== undefined) {
    if (teaching.length > TEACHING_MAX) return { error: `Keep teaching notes to ${TEACHING_MAX.toLocaleString("en-US")} letters or fewer.` };
    value.teaching = teaching;
  }
  if (html !== undefined) {
    const body = sanitizeRich(html, "full");
    const blank = emptyFills(body);
    if (body.length > SLIDE_MAX_LENGTH || blank.length > SLIDE_MAX_LENGTH) return { error: "This slide is too long. Split it into two." };
    Object.assign(value, { body_html: body, blank_html: blank });
  }
  if (answer !== undefined) {
    const clean = sanitizeRich(answer, "full");
    if (clean.length > ANSWER_MAX_LENGTH) return { error: "This answer is too long. Shorten it, or put some of it on another slide." };
    value.answer_html = clean;
  }
  if (typeof c.onHandout === "boolean") value.on_handout = c.onHandout;
  return { value };
}

const SLIDE_PARTS = ["title", "section", "html", "answer", "onHandout", "teaching"] as const;
export type SlidePart = (typeof SLIDE_PARTS)[number];
const PART_WORDS: Record<SlidePart, string> = { title: "title", section: "section", html: "words", answer: "answer", onHandout: "“On the handout”", teaching: "teaching notes" };
/** "title and teaching notes". */
export const partWords = (parts: SlidePart[]) => parts.map((p) => PART_WORDS[p]).join(", ").replace(/, (?=[^,]*$)/, " and ");

/** The same once it's saved: spaces around a title or a section aren't kept, and words are cleaned. */
function samePart(part: SlidePart, a: Slide, b: Slide): boolean {
  if (a[part] === b[part]) return true;
  if (part === "title" || part === "section") return a[part].trim() === b[part].trim();
  return (part === "html" || part === "answer") && sanitizeRich(a[part], "full") === sanitizeRich(b[part], "full");
}
export const changedParts = (was: Slide, now: Slide): SlidePart[] => SLIDE_PARTS.filter((p) => !samePart(p, was, now));
export const pickParts = (slide: Slide, parts: SlidePart[]): SlideChange => Object.fromEntries(parts.map((p) => [p, slide[p]]));

/**
 * A slide changed on a page (`mine`, from `was`) and maybe somewhere else
 * since (`now`): what the page changed, and everything else as it is now.
 */
export const keepNewerSlide = (was: Slide, mine: Slide, now: Slide): Slide => ({ ...now, ...pickParts(mine, changedParts(was, mine)) });
/** What both changed, to different things. */
export const clashingParts = (was: Slide, mine: Slide, now: Slide): SlidePart[] => changedParts(was, mine).filter((p) => !samePart(p, was, now) && !samePart(p, mine, now));

/**
 * After a save, or one that was stopped: the slide is `now`. What this page
 * hasn't touched (`mine` is what's on it, `was` what it knew) follows. What it
 * sent is what it knows; what it has changed since, or that clashed, stays.
 */
export function followSlide(was: Slide, mine: Slide, now: Slide, sent: SlideChange = {}): { known: Slide; mine: Slide } {
  const theirs = SLIDE_PARTS.filter((p) => !(p in sent) && !samePart(p, was, now) && samePart(p, mine, was));
  return { known: { ...was, ...pickParts(now, theirs), ...sent }, mine: { ...mine, ...pickParts(now, theirs) } };
}

/** The handout (its words to fill in taken out) or the answer key, from the slides. */
export const handoutOf = (slides: Slide[], withAnswers: boolean): HandoutPart[] =>
  slides
    .filter((s) => s.onHandout)
    .map((s) => ({ id: s.id, kind: s.kind, section: s.section, title: s.title, html: withAnswers ? s.html : emptyFills(s.html), answer: withAnswers ? s.answer : "" }));

/** Nothing on it to read or write on yet. */
export const emptyHandout = (parts: HandoutPart[]) => parts.every((p) => !p.title && !p.html && !p.answer);

/** In runs under one heading, as the handout shows them. */
export function sectionsOf<T extends { section: string }>(parts: T[]): { section: string; parts: T[] }[] {
  const out: { section: string; parts: T[] }[] = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (last && last.section === p.section) last.parts.push(p);
    else out.push({ section: p.section, parts: [p] });
  }
  return out;
}

export const blanksIn = (html: string) => (html.match(/<span data-fill>/g) ?? []).length;

/** Only a title, or a title and a drawing: Present shows it as a title slide. */
export const isTitleSlide = (s: Pick<Slide, "kind" | "title" | "html">) => s.kind === "notes" && Boolean(s.title.trim()) && !/<(?!\/?div\b)/.test(s.html) && !/data-(?!note-drawing=)/.test(s.html);

/** What a slide is called in a list: its title, or its first words. */
export function slideName(s: Pick<Slide, "title" | "html">): string {
  const words = s.title.trim() || richToPlain(s.html).split("\n")[0].trim();
  return words ? (words.length > 80 ? `${words.slice(0, 79).trimEnd()}…` : words) : "Empty slide";
}

/** "3 blanks · Only on the screen". */
export function slideFacts(s: Slide): string {
  const n = blanksIn(s.html);
  return [s.kind === "question" ? "Question" : s.kind === "activity" ? "Activity" : "", n ? `${n} blank${n === 1 ? "" : "s"}` : "", s.onHandout ? "" : "Not on the handout"].filter(Boolean).join(" · ");
}

/** How a waiting change to a slide reads in See changes. */
export function slideLines(was: Slide, now: Slide): ChangeLine[] {
  const name = `Slide “${slideName(now)}”`;
  const line = (label: string, a: string, b: string): ChangeLine[] => (a === b ? [] : [{ label: `${name}: ${label}`, was: a || "Nothing", now: b || "Nothing" }]);
  const words = (label: string, a: string, b: string) => {
    const lines = textChange(`${name}: ${label}`, a, b);
    return blanksIn(a) === blanksIn(b) ? lines : [...lines.filter((l) => l.was !== undefined || a === ""), { label: `${name}: words to fill in`, was: String(blanksIn(a)), now: String(blanksIn(b)) }];
  };
  return [
    ...line("title", was.title, now.title),
    ...line("section", was.section, now.section),
    ...words("words", was.html, now.html),
    ...words("answer", was.answer, now.answer),
    ...line("on the handout", was.onHandout ? "Yes" : "No", now.onHandout ? "Yes" : "No"),
    ...line("teaching notes", was.teaching, now.teaching),
  ];
}
