// Pictures in unit-video questions (docs/review/video-question-pictures.md):
// how the video editor holds a choice's picture, which pictures a question
// being edited saves, and that the plain text a picture leaves behind is
// never shown as text in the teacher's lists.
import test from "node:test";
import assert from "node:assert/strict";
import { pictureMarker, plainText } from "@/lib/question-pictures";
import { choicePlainFromRich } from "@/lib/question-rich";
import { choiceHtmlWithPicture, choiceWithPicture, draftPictureIds, questionProblem } from "@/lib/video-questions";

const A = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
const B = "1c1c1c1c-1c1c-4c1c-8c1c-1c1c1c1c1c1c";
const C = "2d2d2d2d-2d2d-4d2d-8d2d-2d2d2d2d2d2d";
const node = (id: string) => `<div data-picture="${id}"></div>`;

test("a saved rich choice opens as its picture and its words", () => {
  assert.deepEqual(choiceWithPicture(`${pictureMarker(A)}\nFlask B`, `${node(A)}<p>Flask <strong>B</strong></p>`), {
    picture: A,
    html: "<p>Flask <strong>B</strong></p>",
  });
  assert.deepEqual(choiceWithPicture("Flask A", "<p>Flask A</p>"), { picture: null, html: "<p>Flask A</p>" });
});

test("a choice written before rich text keeps its picture from its marker line", () => {
  const opened = choiceWithPicture(`${pictureMarker(A)}\nFlask B`, null);
  assert.equal(opened.picture, A);
  assert.equal(opened.html, "<p>Flask B</p>");
  assert.deepEqual(choiceWithPicture("Plain words", null), { picture: null, html: "<p>Plain words</p>" });
});

test("a choice saves with its picture first; a picture with no words is still a choice", () => {
  const html = choiceHtmlWithPicture(A, "<p>Flask B</p>");
  assert.equal(html, `${node(A)}<p>Flask B</p>`);
  assert.equal(choicePlainFromRich(html), `${pictureMarker(A)}\nFlask B`);
  assert.equal(choiceHtmlWithPicture(null, "<p>x</p>"), "<p>x</p>");
  const pictureOnly = choicePlainFromRich(choiceHtmlWithPicture(B, ""));
  assert.equal(pictureOnly, pictureMarker(B));
  assert.equal(
    questionProblem({ kind: "choice", prompt: "Which?", choices: ["Flask A", pictureOnly], correctIndex: 0, points: 1 }),
    null,
    "a picture-only choice isn't empty",
  );
  // Round trip: open it again, same picture and words.
  assert.deepEqual(choiceWithPicture(choicePlainFromRich(html), html), { picture: A, html: "<p>Flask B</p>" });
});

test("the pictures a question being edited saves: question, choices (multiple choice only), feedback", () => {
  const d = { prompt: `<p>Look</p>${node(A)}`, choicePictures: [null, B], feedback: `<p>See</p>${node(C)}` };
  assert.deepEqual(draftPictureIds({ ...d, kind: "choice" }), [A, B, C]);
  // A number or written question saves no choices, so their pictures don't count.
  assert.deepEqual(draftPictureIds({ ...d, kind: "number" }), [A, C]);
  assert.deepEqual(draftPictureIds({ ...d, kind: "reflection" }), [A, C]);
  assert.deepEqual(draftPictureIds({ kind: "choice", prompt: "<p>No pictures</p>", choicePictures: [null, null], feedback: "" }), []);
});

test("lists show words only: a picture is (picture), never its marker", () => {
  assert.equal(plainText(`Which flask?\n${pictureMarker(A)}`), "Which flask?\n(picture)");
  assert.doesNotMatch(plainText(`${pictureMarker(A)}\nFlask B`), /\[\[picture/);
});
