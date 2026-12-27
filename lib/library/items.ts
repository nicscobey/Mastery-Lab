// Everything in the library (docs/library-design.md): the lessons and labs
// STEMwise really has. A lab that's only planned isn't here; one a teacher can
// preview but not give to students yet is, and says so.

import { LABS, labRunHref, type LabInfo } from "@/lib/labs/registry";
import { LESSONS } from "@/lib/lessons/catalog";
import type { LibraryItem } from "./kinds";
import { GROUPS, NOTES } from "./notes";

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
  };
};

/** In the order the library lists them: by group, then what can be added first, lessons before labs. */
export const LIBRARY: LibraryItem[] = [...LESSONS, ...LABS.filter((l) => l.status === "available" || l.preview)]
  .map(item)
  .filter((x) => x !== null)
  .sort((a, b) => place(a) - place(b) || Number(b.ready) - Number(a.ready) || Number(a.kind === "lab") - Number(b.kind === "lab"));

function place(x: LibraryItem) {
  const at = (GROUPS[x.subject] ?? []).indexOf(x.group);
  return at < 0 ? 99 : at;
}

export const getLibraryItem = (id: string): LibraryItem | undefined => LIBRARY.find((x) => x.id === id);
