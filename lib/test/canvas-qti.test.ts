import assert from "node:assert/strict";
import { test } from "node:test";
import { bankPictureFiles, parseCanvasExport, skipReason } from "@/lib/canvas-qti";
import { pictureId } from "@/lib/canvas-course/question";
import { hotSpot, item, matching, numberRule, numerical, openAnswer, ordering, png, zip, type ZipFile } from "@/lib/canvas-course/test/made-up-course";
import { pictureIds } from "@/lib/question-pictures";

// The single-quiz import's reader (Skills › Import from Canvas): each question
// is read by the course import's reader, pictures included.

const quizFile = (items: string[], extra: ZipFile[] = [], title = "Kitchen quiz"): Uint8Array =>
  zip([
    {
      name: "kitchen/kitchen.xml",
      data: `<?xml version="1.0" encoding="UTF-8"?>\n<questestinterop><assessment ident="kitchen" title="${title}"><section ident="root_section">${items.join("")}</section></assessment></questestinterop>`,
    },
    ...extra,
  ]);
const oven: ZipFile = { name: "web_resources/Uploaded Media/oven.png", data: png(40, 30) };
const pic = (file: string, alt = "") => `<img src="$IMS-CC-FILEBASE$/${file}" alt="${alt}">`;
const one = (items: string[], extra: ZipFile[] = [oven]) => parseCanvasExport(quizFile(items, extra)).banks[0];

test("a question with a picture comes over with a picture line and the file it comes from", () => {
  const bank = one([item(`<p>What is this?</p>${pic("Uploaded%20Media/oven.png", "An oven")}`)]);
  assert.equal(bank.skipped.length, 0);
  const [q] = bank.questions;
  assert.equal(q.pictures?.length, 1);
  const [p] = q.pictures!;
  assert.deepEqual(p, { id: p.id, file: "web_resources/Uploaded Media/oven.png", alt: "An oven" });
  assert.equal(p.id, pictureId(q.sourceId, 1));
  assert.deepEqual(pictureIds(q.prompt), [p.id]);
  assert.match(q.prompt, /^What is this\?\n+\[\[picture:[0-9a-f-]{36}\]\]$/);
});

test("reading the same file twice gives the same picture ids (so importing it again makes no copies)", () => {
  const file = quizFile([item(`<p>Same?</p>${pic("Uploaded%20Media/oven.png")}`)], [oven]);
  const a = parseCanvasExport(file).banks[0].questions[0];
  const b = parseCanvasExport(file).banks[0].questions[0];
  assert.equal(a.prompt, b.prompt);
});

test("a file name written with other capitals still finds the file, under the export's own name", () => {
  const [q] = one([item(`<p>Which?</p>${pic("uploaded%20media/OVEN.png")}`)]).questions;
  assert.equal(q.pictures?.[0].file, "web_resources/Uploaded Media/oven.png");
});

test("pictures in answer choices and in the explanation come over", () => {
  const [q] = one([
    item("<p>Which is the oven?</p>", {
      choices: [pic("Uploaded%20Media/oven.png", "Oven"), "A fridge", "A sink"],
      why: `<p>It's hot.</p>${pic("Uploaded%20Media/oven.png", "Oven again")}`,
    }),
  ]).questions;
  assert.equal(q.pictures?.length, 2);
  assert.equal(pictureIds(q.choices[0]).length, 1);
  assert.equal(pictureIds(q.explanation).length, 1);
  // Both use the one file: it's got ready once.
  assert.deepEqual(bankPictureFiles([q]), ["web_resources/Uploaded Media/oven.png"]);
});

test("a picture that isn't in the export, or is on another website, stays behind and says why", () => {
  const bank = one(
    [
      item(`<p>Missing file</p>${pic("Uploaded%20Media/gone.png")}`),
      item(`<p>Elsewhere</p><img src="https://example.com/a.png">`),
      item("<p>Plain</p>"),
    ],
    [oven],
  );
  assert.equal(bank.questions.length, 1);
  assert.deepEqual(
    bank.skipped.map((s) => [s.preview, s.reason]),
    [
      ["Missing file (picture)", "Its picture isn't in the export"],
      ["Elsewhere (picture)", "Its picture isn't in the export"],
    ],
  );
});

test("a choice with two pictures becomes one picture; with one of them missing it stays behind", () => {
  const bank = one([item("<p>Pick</p>", { choices: [pic("Uploaded%20Media/oven.png") + pic("Uploaded%20Media/oven.png"), "B", "C"] })]);
  assert.deepEqual(bank.questions[0].pictures?.map((p) => p.file), ["web_resources/Uploaded Media/oven.png<+>web_resources/Uploaded Media/oven.png"]);
  const gone = one([item("<p>Pick</p>", { choices: [pic("Uploaded%20Media/oven.png") + pic("Uploaded%20Media/gone.png"), "B", "C"] })]);
  assert.equal(gone.skipped[0].reason, "Its picture isn't in the export");
});

test("a number question with a picture comes over with its key and picture", () => {
  const [q] = one([numerical(`<p>How hot is it in °C?</p>${pic("Uploaded%20Media/oven.png")}`, [numberRule.exact("180")])]).questions;
  assert.equal(q.number?.answers[0].kind, "exact");
  assert.equal(q.pictures?.length, 1);
});

test("an equation picture becomes text, as in the course import", () => {
  const [q] = one([item(`<p>Area: <img class="equation_image" src="/equation_images/x" data-equation-content="\\pi r^2"></p>`)]).questions;
  assert.equal(q.pictures, undefined);
  assert.match(q.prompt, /π/);
});

test("other question kinds and unreadable answers keep this page's reasons", () => {
  const bank = one([
    item("<p>Write about it</p>", { type: "formula_question", choices: [] }),
    numerical("<p>Broken</p>", ['<varequal respident="response1">six</varequal>']),
    item("<p>Fine</p>"),
  ]);
  assert.deepEqual(
    bank.skipped.map((s) => s.reason),
    ["Formula questions aren't supported yet", "Its right answer couldn't be read"],
  );
  assert.equal(bank.questions.length, 1);
  assert.equal(skipReason("picture", "multiple_choice_question"), "Has a video, sound or picture file STEMwise can't show");
});

test("the quiz's title names the set of questions; a file with no questions is refused plainly", () => {
  assert.equal(parseCanvasExport(quizFile([item("<p>Q</p>")], [], "Ovens")).banks[0].title, "Ovens");
  assert.throws(() => parseCanvasExport(zip([{ name: "a.txt", data: "hi" }])), /No Canvas questions were found/);
  assert.throws(() => parseCanvasExport(new Uint8Array([1, 2, 3])), /doesn't look like a \.zip/);
});

test("the newer types come over with their settings, and the picture students click", () => {
  const hot = { name: "web_resources/Uploaded Media/7f3a", data: png(80, 60) };
  const bank = one(
    [
      matching("<p>Match.</p>", [["Whisk", "Beats"], ["Oven", "Bakes"]]),
      ordering("<p>Order.</p>", ["Mix", "Bake"]),
      hotSpot("<p>Click the oven.</p>", "$IMS-CC-FILEBASE$/Uploaded Media/7f3a", [{ rarea: "Rectangle", at: "0.1,0.1,0.5,0.5" }]),
      openAnswer("essay_question", "<p>Why?</p>"),
    ],
    [hot],
  );
  assert.deepEqual(bank.skipped, []);
  assert.deepEqual(bank.questions.map((q) => [q.spec?.type, q.choices.length, q.correctIndex, q.partPoints]), [["match", 0, 0, undefined], ["order", 0, 0, false], ["click", 0, 0, undefined], ["written", 0, 0, undefined]]);
  assert.deepEqual(bank.questions[2].pictures?.map((p) => p.file), [hot.name]);
});
