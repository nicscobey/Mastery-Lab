// Picture markers in question text (lib/question-pictures.ts) and the
// browser shrinker's checks and sizes (lib/picture-shrink.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { hasPictures, pictureIds, pictureMarker, plainText, questionPictureIds, textParts, undescribedCount } from "../question-pictures";
import { fitSize, pictureFileProblem } from "../picture-shrink";

const A = "11111111-2222-4333-8444-555555555555";
const B = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("a marker line becomes a picture between runs of text", () => {
  const text = `What is the volume?\n${pictureMarker(A)}\nGive units.`;
  assert.deepEqual(textParts(text), [
    { kind: "text", text: "What is the volume?" },
    { kind: "picture", id: A },
    { kind: "text", text: "Give units." },
  ]);
});

test("a marker only counts on a line of its own", () => {
  const text = `See ${pictureMarker(A)} here`;
  assert.deepEqual(textParts(text), [{ kind: "text", text }]);
  assert.equal(hasPictures(text), false);
});

test("Windows line endings and a picture alone still read", () => {
  assert.deepEqual(textParts(`${pictureMarker(A)}\r\n${pictureMarker(B)}`), [
    { kind: "picture", id: A },
    { kind: "picture", id: B },
  ]);
  assert.deepEqual(pictureIds(pictureMarker(B)), [B]);
});

test("not a picture: upper-case or short ids stay text", () => {
  assert.equal(hasPictures(`[[picture:${B.toUpperCase()}]]`), false);
  assert.equal(hasPictures("[[picture:1234]]"), false);
  assert.equal(hasPictures(null), false);
});

test("blank lines around a picture don't make empty runs", () => {
  const parts = textParts(`Top\n\n${pictureMarker(A)}\n\n\nBottom`);
  assert.deepEqual(parts.map((p) => p.kind), ["text", "picture", "text"]);
});

test("plain text shows (picture) where a picture goes", () => {
  assert.equal(plainText(`Look:\n${pictureMarker(A)}`), "Look:\n(picture)");
  assert.equal(plainText("No pictures"), "No pictures");
});

test("a question's ids come from every text, in order", () => {
  assert.deepEqual(questionPictureIds([pictureMarker(B), null, `x\n${pictureMarker(A)}`]), [B, A]);
});

test("SVG and other files are refused with what to do", () => {
  assert.match(pictureFileProblem({ type: "image/svg+xml", name: "a.svg", size: 10 })!, /SVG/);
  assert.match(pictureFileProblem({ type: "", name: "diagram.SVG", size: 10 })!, /SVG/);
  assert.match(pictureFileProblem({ type: "application/pdf", name: "a.pdf", size: 10 })!, /PNG, JPEG, GIF or WebP/);
  assert.match(pictureFileProblem({ type: "image/png", name: "a.png", size: 11 * 1024 * 1024 })!, /10 MB/);
  assert.equal(pictureFileProblem({ type: "image/png", name: "a.png", size: 5000 }), null);
});

test("the longest side shrinks to 1600 and small pictures stay their size", () => {
  assert.deepEqual(fitSize(4000, 3000), { width: 1600, height: 1200 });
  assert.deepEqual(fitSize(1000, 5000), { width: 320, height: 1600 });
  assert.deepEqual(fitSize(640, 480), { width: 640, height: 480 });
  assert.deepEqual(fitSize(10000, 2), { width: 1600, height: 1 });
});

test("undescribedCount: a picture with no description, or only spaces, counts; described ones don't", () => {
  const pic = (alt: string) => ({ url: null, width: 10, height: 10, alt });
  assert.equal(undescribedCount({}), 0);
  assert.equal(undescribedCount({ a: pic("A beaker"), b: pic(""), c: pic("   ") }), 2);
  assert.equal(undescribedCount({ a: pic("A beaker") }), 0);
});
