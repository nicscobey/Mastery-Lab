// Everything in the library (docs/library-design.md): the lessons and labs
// STEMwise really has, and the practice, checks and tests that go with them. A lab that's only planned isn't here; one a teacher can
// preview but not give to students yet is, and says so.

import { LABS, labRunHref, type LabInfo } from "@/lib/labs/registry";
import { LESSONS } from "@/lib/lessons/catalog";
import { CHECKS } from "./checks";
import type { LibraryItem, LibraryKind } from "./kinds";
import { GROUPS, NOTES } from "./notes";
import { PRACTICE } from "./practice";
import { TESTS, testSize } from "./tests";

const item = (lab: LabInfo): LibraryItem | null => {
  const note = NOTES[lab.id];
  if (!note) return null;
  return {
    id: lab.id,
    kind: lab.lesson ? "lesson" : "lab",
    name: lab.name,
    subject: lab.subject,
    group: note.group,
    topics: note.topics,
    unitWords: note.unitWords ?? [],
    summary: lab.summary,
    minutes: lab.minutes,
    standards: lab.standards,
    goals: lab.lesson?.goals ?? note.goals ?? [],
    mistakes: lab.lesson?.mistakes ?? note.mistakes ?? [],
    teaches: lab.lesson?.words ?? [],
    words: [...lab.keywords, ...(note.words ?? [])],
    use: note.use,
    skip: note.skip ?? null,
    ready: lab.status === "available",
    preview: labRunHref(lab.id, "guided", { preview: true }),
    goesWith: PRACTICE.find((p) => p.with === lab.id)?.id ?? null,
    check: CHECKS.find((c) => c.with === lab.id)?.id ?? null,
    test: TESTS.find((t) => t.with === lab.id)?.id ?? null,
    skills: [],
    questions: null,
  };
};

const WHOLE = [...LESSONS, ...LABS.filter((l) => l.status === "available" || l.preview)].map(item).filter((x) => x !== null);

/** Practice is about what its lesson is about, and is found by the same words. */
const practice = PRACTICE.flatMap((p): LibraryItem[] => {
  const lesson = WHOLE.find((x) => x.id === p.with);
  return lesson ? [{ ...lesson, id: p.id, kind: "practice", name: p.name, summary: p.summary, minutes: 15, goals: p.skills.map((s) => s.about), mistakes: [], teaches: [], use: p.use, skip: null, ready: true, preview: null, goesWith: p.with, check: null, test: null, skills: p.skills }] : [];
});
const checks = CHECKS.flatMap((c): LibraryItem[] => {
  const lesson = WHOLE.find((x) => x.id === c.with);
  return lesson ? [{ ...lesson, id: c.id, kind: "check", name: c.name, summary: c.summary, minutes: c.minutes, goals: c.goals, mistakes: [], teaches: [], use: c.use, skip: null, ready: true, preview: null, goesWith: c.with, check: null, test: null, questions: c.questions }] : [];
});
const tests = TESTS.flatMap((t): LibraryItem[] => {
  const lesson = WHOLE.find((x) => x.id === t.with);
  return lesson ? [{ ...lesson, id: t.id, kind: "test", name: t.name, summary: t.summary, minutes: t.minutes, goals: t.skills.map((s) => s.title), mistakes: [], teaches: [], use: t.use, skip: null, ready: true, preview: null, goesWith: t.with, check: null, test: null, questions: testSize(t.skills) }] : [];
});

const ORDER: LibraryKind[] = ["lesson", "practice", "check", "test", "lab"];

/** In the order the library lists them: by group, then what can be added first, lessons before labs. */
export const LIBRARY: LibraryItem[] = [...WHOLE, ...practice, ...checks, ...tests].sort((a, b) => place(a) - place(b) || Number(b.ready) - Number(a.ready) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

function place(x: LibraryItem) {
  // One subject after another.
  const subject = Object.keys(GROUPS).indexOf(x.subject), at = (GROUPS[x.subject] ?? []).indexOf(x.group);
  return (subject < 0 ? 99 : subject) * 100 + (at < 0 ? 99 : at);
}

export const getLibraryItem = (id: string): LibraryItem | undefined => LIBRARY.find((x) => x.id === id);
