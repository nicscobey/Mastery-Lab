// Drawings a slide can hold (docs/made-notes-design.md §1): a picture of
// STEMwise's own (public/note-drawings/), with a fixed number of words around
// it. The words are the slide's, so any of them can be a blank. Where each
// word sits is in app/globals.css (.drawing). One with no picture is all
// words, in boxes.

export const NOTE_DRAWINGS: Record<string, { words: number; about: string; picture?: false }> = {
  "equation-parts": { words: 5, about: "The equation 2 H₂O₂ (l) → 2 H₂O (g) + O₂ (g). Its parts, in order: the left side, the right side, the 2 in front of H₂O₂, the (g) after H₂O, and the small 2 in O₂." },
  balance: { words: 3, about: "A balance, level, with the same three atoms on each side." },
  "balance-cover": { words: 0, about: "" },
  "two-waters": { words: 1, about: "2 H₂O: two molecules, each with one O atom and two H atoms." },
  "same-atoms": { words: 2, about: "The same three atoms before and after an arrow." },
  "water-and-peroxide": { words: 2, about: "A molecule with one O atom and two H atoms, and a molecule with two O atoms and two H atoms." },
  "bca-cover": { words: 0, about: "" },
  "hydrogen-and-oxygen": { words: 3, about: "Two molecules of two H atoms each, plus one molecule of two O atoms, make two molecules with one O atom and two H atoms each." },
  "three-steps": { words: 3, about: "", picture: false },
  "there-by": { words: 3, about: "", picture: false },
  "one-to-three": { words: 4, about: "", picture: false },
};
export const isNoteDrawing = (name: string | null | undefined): name is string => typeof name === "string" && Object.hasOwn(NOTE_DRAWINGS, name);
export const drawingSrc = (name: string) => `/note-drawings/${name}.svg`;
