// The Find box (docs/materials-design.md §3): what a teacher's words match.
// Their words don't have to be ours: "worksheet" finds hand-ins, and a small
// slip in spelling still finds it. Pure: unit-tested in lib/test/find.test.ts.

import { classMaterialsPath, classNewsPath, classOverviewPath, classSettingsPath, classStudentsPath, classSyllabusPath, classUnitsPath, courseImportPath, managePeriodsPath, rubricsPath } from "@/lib/paths";
import type { Material, MaterialKind } from "@/lib/materials";

/** A thing found: a row of Materials, with the class it's in. */
export type FindRow = Material & { courseId: string; course: string; unit: string | null };
export type FindStudent = { id: string; name: string; place: string; courseId: string };
/** What the box knows as soon as it's opened. */
export type FindIndex = { here: FindRow[]; elsewhere: FindRow[]; students: FindStudent[] };
/** Words found inside things, which the box asks for as someone types. */
export type InsideHit = { id: string; where: string; text: string };

const clean = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const singular = (w: string) => (w.length > 4 ? w.replace(/s$/, "") : w);
/** Its words; "hand-in" is one. */
export const wordsOf = (s: string) => clean(s).replace(/\bhand[\s-]in/g, "handin").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The same word, or one letter off (added, missing, changed, or two swapped) in a word of five or more. */
export function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return (
    a.slice(i + 1) === b.slice(i) ||
    a.slice(i) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

/** Words teachers bring from elsewhere, the kinds they mean here, and what to say about it. */
const OTHER_WORDS: Record<string, { kinds: MaterialKind[]; note?: string }> = {
  worksheet: { kinds: ["handin"], note: "Worksheets are called hand-ins here." },
  homework: { kinds: ["practice", "handin"], note: "Homework is called practice here, or a hand-in if students turn it in." },
  assignment: { kinds: ["practice", "handin", "test", "lesson", "lab"], note: "Assignments are called practice, hand-ins, assessments, lessons or labs here." },
  essay: { kinds: ["handin"], note: "Essays are called hand-ins here." },
  project: { kinds: ["handin"], note: "Projects are called hand-ins here." },
  exam: { kinds: ["test"], note: "Exams are called assessments here." },
  quiz: { kinds: ["test"] },
  quizze: { kinds: ["test"] },
  test: { kinds: ["test"] },
  assessment: { kinds: ["test"] },
  practice: { kinds: ["practice"] },
  handin: { kinds: ["handin"] },
  lesson: { kinds: ["lesson"] },
  tutorial: { kinds: ["lesson", "video"], note: "Tutorials are called lessons or videos here." },
  lab: { kinds: ["lab"] },
  simulation: { kinds: ["lab"], note: "Simulations are called labs here." },
  video: { kinds: ["video"] },
  movie: { kinds: ["video"], note: "Movies are called videos here." },
  rubric: { kinds: ["rubric"] },
  skill: { kinds: ["skill"] },
  standard: { kinds: ["skill"], note: "Standards are called skills here." },
  objective: { kinds: ["skill"], note: "Objectives are called skills here." },
  outcome: { kinds: ["skill"], note: "Outcomes are called skills here." },
  bank: { kinds: ["skill"], note: "Question banks are inside skills here." },
  announcement: { kinds: ["news"], note: "Announcements are called class news here." },
  message: { kinds: ["news"], note: "Messages to a class are called class news here." },
  slide: { kinds: ["notes", "link", "file"], note: "Slides are in notes here, or under links and files." },
  pdf: { kinds: ["file"], note: "PDFs are under links and files here." },
  document: { kinds: ["file", "resource"], note: "Documents are resources here, or links and files." },
  page: { kinds: ["resource"], note: "Pages are called resources here." },
  reading: { kinds: ["resource"], note: "Readings are called resources here." },
  note: { kinds: ["notes", "resource", "text"] },
  deck: { kinds: ["notes", "link", "file"], note: "Slides are in notes here, or under links and files." },
  link: { kinds: ["link"] },
  file: { kinds: ["file"] },
  resource: { kinds: ["resource"] },
  module: { kinds: [], note: "Modules are called units here." },
};

function otherWord(word: string) {
  const w = singular(word);
  if (w in OTHER_WORDS) return OTHER_WORDS[w];
  const key = Object.keys(OTHER_WORDS).find((x) => nearly(w, x));
  return key ? OTHER_WORDS[key] : null;
}

/** "Worksheets are called hand-ins here.", or null. */
export function wordNote(query: string): string | null {
  for (const w of wordsOf(query)) {
    const note = otherWord(w)?.note;
    if (note) return note;
  }
  return null;
}

const hasWord = (text: string, word: string) => {
  const t = clean(text);
  return t.includes(word) || (word.length >= 5 && wordsOf(text).some((x) => nearly(singular(word), singular(x))));
};
const isKind = (kind: MaterialKind, word: string) => otherWord(word)?.kinds.includes(kind) === true;

/** How well a thing matches: 0 not at all; its name first, then its kind, then its words inside. */
export function matchScore(row: Pick<Material, "title" | "kind" | "inside">, query: string): number {
  const q = clean(query).trim();
  if (!q) return 0;
  const title = clean(row.title);
  if (title.startsWith(q)) return 5;
  if (title.includes(q)) return 4;
  const words = wordsOf(query);
  if (words.length === 0) return 0;
  if (words.every((w) => hasWord(row.title, w) || isKind(row.kind, w))) return words.some((w) => hasWord(row.title, w)) ? 3 : 1;
  if (row.inside !== null && clean(row.inside).includes(q)) return 2;
  return 0;
}

/**
 * What matches, best first; the same score, newest first. `inside`: ids found by their words inside.
 * A skill's questions are named after it, so they come after everything else
 * with the words in its name: a full skill would push the rest off the list.
 */
export function findRows<T extends Material>(rows: T[], query: string, inside: ReadonlySet<string> = new Set()): T[] {
  return rows
    .map((row) => ({ row, score: Math.min(Math.max(matchScore(row, query), inside.has(row.id) ? 2 : 0), row.kind === "question" ? 2.5 : 5) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || Date.parse(b.row.changedAt) - Date.parse(a.row.changedAt))
    .map((x) => x.row);
}

/** The piece of a longer text around the words, split so they can be marked. Null if they aren't in it. */
export function pieceOf(text: string, query: string): { before: string; hit: string; after: string } | null {
  // Compared letter by letter, so the piece's places are the text's own.
  const low = text.toLowerCase();
  const tries = [query.trim().toLowerCase(), ...wordsOf(query)].filter(Boolean);
  for (const q of tries) {
    const at = low.indexOf(q);
    if (at < 0 || low.length !== text.length) continue;
    let from = Math.max(0, at - 50);
    if (from > 0) from = Math.max(from, low.lastIndexOf(" ", from + 12) + 1);
    if (from > at) from = at;
    const to = Math.min(text.length, at + q.length + 70);
    return { before: (from > 0 ? "…" : "") + text.slice(from, at), hit: text.slice(at, at + q.length), after: text.slice(at + q.length, to) + (to < text.length ? "…" : "") };
  }
  return null;
}

export const findStudents = (students: FindStudent[], query: string) => {
  const words = wordsOf(query);
  return words.length === 0 ? [] : students.filter((s) => words.every((w) => wordsOf(s.name).some((n) => n.startsWith(w) || nearly(w, n))));
};

/** The words are the start of a student's name as it's spelled: they're who's looked for, so they come first. */
export const namesStudent = (students: FindStudent[], query: string) => {
  const words = wordsOf(query);
  return words.length > 0 && students.some((s) => words.every((w) => wordsOf(s.name).some((n) => n.startsWith(w))));
};

// Pages and settings --------------------------------------------------------------

export type FindPlace = { name: string; about: string; href: string };
type Place = FindPlace & { words: string };

/** A class's pages. A helper has only some. */
export function classPlaces(courseId: string, helper: boolean): Place[] {
  const settings = classSettingsPath(courseId);
  const all: (Place & { helper?: boolean })[] = [
    { name: "Units", about: "This class", href: classUnitsPath(courseId), words: "units modules order week", helper: true },
    { name: "Materials", about: "This class", href: classMaterialsPath(courseId), words: "materials everything all list library" },
    { name: "Overview", about: "This class", href: classOverviewPath(courseId), words: "overview home page contact front" },
    { name: "Syllabus", about: "This class", href: classSyllabusPath(courseId), words: "syllabus" },
    { name: "Students", about: "This class", href: classStudentsPath(courseId), words: "students roster people enroll names", helper: true },
    { name: "Join codes", about: "On Students", href: classStudentsPath(courseId), words: "join code class codes add student enroll invite" },
    { name: "Periods", about: "Add, rename or archive one", href: managePeriodsPath(courseId), words: "periods sections add period rename archive" },
    { name: "Late work", about: "Settings", href: settings, words: "late policy late work penalty deduct points missing zero" },
    { name: "Gradebook categories", about: "Settings", href: settings, words: "categories category weights weighted gradebook percent drop lowest" },
    { name: "Letter grades and semesters", about: "Settings", href: settings, words: "letter grades scale semester quarter" },
    { name: "Settings", about: "This class", href: settings, words: "settings options defaults preferences calculator teachers co-teacher helper stars" },
    { name: "Class news", about: "All posts and drafts", href: classNewsPath(courseId), words: "class news announcements announcement messages message post" },
    { name: "Rubrics", about: "All rubrics in this class", href: rubricsPath(courseId), words: "rubrics rubric" },
    { name: "Import a Canvas course", about: "Bring in a file from Canvas", href: courseImportPath(courseId), words: "canvas import imscc" },
  ];
  return all.filter((p) => !helper || p.helper);
}

export const homePlaces: Place[] = [
  { name: "My Classes", about: "All your classes", href: "/classes", words: "classes courses class archived past" },
  { name: "Library", about: "Lessons, labs, practice and checks to add to a class", href: "/library", words: "library lesson lessons lab labs practice questions stemwise catalog browse resources ready made" },
  { name: "Needs grading", about: "Work to grade in every class", href: "/needs-grading", words: "grading grade ungraded" },
  { name: "Class news", about: "All posts and drafts", href: "/class-news", words: "class news announcements announcement messages message post" },
  { name: "School calendar", about: "Your profile", href: "/profile/school-calendar", words: "school calendar bell schedule days off holidays" },
  { name: "Your profile", about: "Name, email and news choices", href: "/profile", words: "profile account name email password notifications" },
];

export function findPlaces(places: Place[], query: string): FindPlace[] {
  const words = wordsOf(query).filter((w) => w.length > 1);
  if (words.length === 0) return [];
  return places
    .filter((p) => words.every((w) => wordsOf(`${p.name} ${p.words}`).some((x) => x.startsWith(w) || nearly(singular(w), singular(x)))))
    .map(({ name, about, href }) => ({ name, about, href }))
    .slice(0, 3);
}
