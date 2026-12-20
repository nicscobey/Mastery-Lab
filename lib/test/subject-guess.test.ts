// Guessing a new class's subject from its name (lib/subject-guess.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { guessSubject } from "../subject-guess";

test("common class names, short forms and partial words", () => {
  const cases: [string, string | null][] = [
    ["Honors Chemistry", "chemistry"],
    ["Honors Chem", "chemistry"],
    ["AP Chem B", "chemistry"],
    ["AP Bio", "biology"],
    ["Biology 1", "biology"],
    ["Anatomy & Physiology", "biology"],
    ["Life Science 7", "biology"],
    ["AP Physics C: Mechanics", "physics"],
    ["Physical Science", "physics"],
    ["Conceptual Physics", "physics"],
    ["APES", "earth-science"],
    ["AP Environmental Science", "earth-science"],
    ["Earth & Space", "earth-science"],
    ["Astronomy", "earth-science"],
    ["Algebra II", "math"],
    ["Geometry", "math"],
    ["Pre-Calc", "math"],
    ["AP Calculus AB", "math"],
    ["AP Stats", "math"],
    ["Math 8", "math"],
    ["AP CSP", "computer-science"],
    ["Comp Sci", "computer-science"],
    ["Intro to Programming", "computer-science"],
    ["Computer Science Principles", "computer-science"],
  ];
  for (const [name, subject] of cases) assert.equal(guessSubject(name), subject, name);
});

test("no guess when the name says nothing about a subject", () => {
  for (const name of ["", "Period 3", "Homeroom", "Advisory", "Mr. Lee's class", "Science 7"]) assert.equal(guessSubject(name), null, name);
});

test("the first word that names a subject decides", () => {
  assert.equal(guessSubject("Chemistry for Biology majors"), "chemistry");
  assert.equal(guessSubject("Biochemistry"), "biology");
});
