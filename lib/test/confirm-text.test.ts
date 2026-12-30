import assert from "node:assert/strict";
import test from "node:test";
import { confirmWords } from "@/lib/confirm-text";

test("the question is the title, the rest is the body", () => {
  assert.deepEqual(confirmWords("Archive Moles quiz? Students stop seeing it; their work stays in Grades.", "Archive"), {
    title: "Archive Moles quiz?",
    body: "Students stop seeing it; their work stays in Grades.",
  });
});

test("a question at the end", () => {
  assert.deepEqual(confirmWords("3 students can still take this assessment. Release answers anyway?", "Release"), {
    title: "Release answers anyway?",
    body: "3 students can still take this assessment.",
  });
});

test("a question in the middle", () => {
  assert.deepEqual(confirmWords("3 students have started this. Hide it anyway? Their work and grades are kept.", "Hide"), {
    title: "Hide it anyway?",
    body: "3 students have started this. Their work and grades are kept.",
  });
});

test("only a question, or none", () => {
  assert.deepEqual(confirmWords("Delete this question permanently?", "Delete"), { title: "Delete this question permanently?", body: "" });
  assert.deepEqual(confirmWords("Lena has already seen the right answers for this assessment.", "Allow another attempt"), {
    title: "Allow another attempt?",
    body: "Lena has already seen the right answers for this assessment.",
  });
});

test("a full stop in a name doesn't cut the title", () => {
  assert.equal(confirmWords("Remove Dr. Ito's notes? This can't be undone.", "Remove").title, "Remove Dr. Ito's notes?");
});

test("a name with a full stop or a question mark in it loses no words", () => {
  for (const message of ["Remove Dr. Ito's notes? This can't be undone.", "Archive What is a mole? Students stop seeing it.", "Remove Why? How? from this class? Nothing is lost."]) {
    const w = confirmWords(message, "Remove");
    for (const word of message.split(/\s+/)) assert.ok(`${w.title} ${w.body}`.includes(word), `${word} in ${message}`);
  }
});

test("a question mark inside a quoted name doesn't end the question", () => {
  assert.deepEqual(confirmWords("Close “Why bond? Quiz 1” in Period 2 now? Nobody can start it.", "Close now"), { title: "Close “Why bond? Quiz 1” in Period 2 now?", body: "Nobody can start it." });
  assert.deepEqual(confirmWords("Delete “Why bond?” Its questions go too.", "Delete"), { title: "Delete “Why bond?”", body: "Its questions go too." });
});
