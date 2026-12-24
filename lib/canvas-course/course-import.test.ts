import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { openCourseExport } from "@/lib/canvas-course/archive";
import { HTML_MAX, htmlToText } from "@/lib/canvas-course/html-text";
import { cleanInstructions } from "@/lib/canvas-course/job";
import { latexToText } from "@/lib/canvas-course/latex";
import { COURSE_LIMITS, CourseImportError } from "@/lib/canvas-course/limits";
import { pictureType, preparePictures } from "@/lib/canvas-course/import-pictures";
import { joinedPieces } from "@/lib/canvas-course/joined-pictures";
import { looksLikePractice, pictureFiles, planCourse, type PlannedItem } from "@/lib/canvas-course/plan";
import { exportFile, isSkipped, pictureId, readQuestion } from "@/lib/canvas-course/question";
import { hasPictures } from "@/lib/question-pictures";
import { readCourse } from "@/lib/canvas-course/read-course";
import { attentionGroups, importCounts, neededPictures, noteText, quizSkills, skillSizes, skipGroup, skippedGroups, smallSkillGroups, type ImportItem } from "@/lib/canvas-course/report";
import { slimCourseExport } from "@/lib/canvas-course/slim";
import { canvasNumberSpec } from "@/lib/canvas-number";
import { cleanPassageHtml, isCanvasLink } from "@/lib/canvas-course/passage";
import { item, kindsFiles, madeUpCourse, matching, multipleAnswers, ordering, passageFiles, numberRule, numerical, png, quiz, zip, type ZipFile } from "@/lib/canvas-course/test/made-up-course";
import { parseXml } from "@/lib/canvas-course/xml";
import { isNeeded, safePath, SIZES_FILE } from "@/lib/canvas-course/zip-directory";

const parse = (text: string) => parseXml(new TextEncoder().encode(text));
const one = (source: string) => readQuestion(parse(source));
const open = (files: ZipFile[]) => openCourseExport(zip(files));
const planned = async () => planCourse(readCourse(await open(madeUpCourse())));
const find = (items: PlannedItem[], title: string) => items.find((i) => i.title === title)!;
const refuses = (work: () => unknown, message: RegExp) =>
  assert.rejects(async () => work(), (e) => e instanceof CourseImportError && message.test(e.message));

// ---- The file ----------------------------------------------------------------

test("the browser's small copy keeps what the import reads (pages' text and the files' sizes too), and no pictures or files", async () => {
  const whole = zip(madeUpCourse());
  const small = new Uint8Array(await (await slimCourseExport(new Blob([whole]))).arrayBuffer());
  assert.ok(small.byteLength < whole.byteLength);
  const files = await openCourseExport(small);
  assert.ok(files.has("imsmanifest.xml") && files.has("non_cc_assessments/bank1.xml.qti"));
  assert.equal([...files.keys()].some((n) => /^web_resources\//.test(n)), false);
  // R5: pages come over as text; their files stay behind, listed with their sizes.
  assert.ok(files.has("wiki_content/bread-notes.html"));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(files.get(SIZES_FILE))), { "web_resources/oven.png": 50_000 });
  // The same course comes out of both.
  assert.deepEqual(planCourse(readCourse(files)), planCourse(readCourse(await openCourseExport(whole))));
});

test("a file that isn't a course export is refused, saying what to do", async () => {
  await refuses(() => slimCourseExport(new Blob(["not a zip at all, just some text"])), /\.imscc file Canvas gave you/);
  await refuses(() => slimCourseExport(new Blob([zip([{ name: "notes.xml", data: "<a/>" }])])), /Export Course Content/);
  await refuses(async () => readCourse(await open([{ name: "imsmanifest.xml", data: "<manifest/>" }])), /Import questions from one quiz/);
  const cut = zip(madeUpCourse()).slice(0, 9000);
  await refuses(() => openCourseExport(cut), /Canvas/);
});

test("zip bomb: a file that unpacks past the size it claims is stopped, and so is one that claims too much", async () => {
  const big = new Uint8Array(30 * 1024 * 1024);
  assert.ok(deflateRawSync(big).byteLength < 100_000);
  await refuses(() => open([{ name: "imsmanifest.xml", data: big, claim: 100 }]), /damaged/);
  await refuses(() => open([{ name: "imsmanifest.xml", data: big }]), /more questions and settings/);
  // Many files that are each small enough.
  const many = Array.from({ length: 10 }, (_, i) => ({ name: `course_settings/f${i}.xml`, data: new Uint8Array(1), claim: 19 * 1024 * 1024 }));
  await refuses(() => open(many), /more questions and settings/);
});

test("too many files, and a made-up file count, are refused before the list is read", async () => {
  const bytes = zip([{ name: "imsmanifest.xml", data: "<manifest/>" }]);
  const view = new DataView(bytes.buffer);
  view.setUint32(bytes.byteLength - 22 + 12, 0xfffffff0, true);
  await refuses(() => openCourseExport(bytes), /too many to import/);
  assert.equal(COURSE_LIMITS.entries, 50_000);
});

test("file names that leave the archive are refused", async () => {
  for (const name of ["../evil.xml", "a/../../evil.xml", "/etc/passwd", "C:/x.xml", "a\\b.xml", "a\u0000b.xml", ""]) assert.equal(safePath(name), false, name);
  assert.equal(safePath("course_settings/a..b.xml"), true);
  await refuses(() => open([...madeUpCourse(), { name: "course_settings/../../evil.xml", data: "<a/>" }]), /Canvas wouldn't make/);
  assert.equal(isNeeded("web_resources/hidden.xml"), false);
});

test("XML: no DOCTYPE, no entities of its own, no broken or bottomless files", () => {
  const xxe = '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>';
  assert.throws(() => parse(xxe), CourseImportError);
  assert.throws(() => parse('<!DOCTYPE a [<!ENTITY a "ha"><!ENTITY b "&a;&a;">]><a>&b;</a>'), CourseImportError);
  assert.equal(parse("<a>&x; &amp; &#65;</a>").text, "&x; & A");
  for (const broken of ["<a>", "<a></b>", "<a/><b/>", "<a", "</a>", "", "<a><![CDATA[x</a>"]) assert.throws(() => parse(broken), CourseImportError, broken);
  assert.throws(() => parse("<a>".repeat(200) + "</a>".repeat(200)), CourseImportError);
  assert.equal(parse('<n:a n:b="1 > 0"><![CDATA[<b>&amp;</b>]]></n:a>').attrs.b, "1 > 0");
  assert.equal(parse('<a __proto__="x"/>').attrs.polluted, undefined);
});

test("a file made to keep the reader busy is read quickly anyway", () => {
  const started = Date.now();
  parse(`<a ${"b".repeat(3_000_000)}></a>`);
  parse(`<a ${"b ".repeat(1_000_000)}></a>`);
  assert.equal(htmlToText("<p>".repeat(1_000_000)).text.length, HTML_MAX);
  htmlToText("<p> ".repeat(HTML_MAX / 4));
  assert.ok(Date.now() - started < 8_000, `${Date.now() - started} ms`);
});

// ---- Questions -----------------------------------------------------------------

test("a multiple-choice question comes over as plain text with its answer and explanation", () => {
  const q = one(item("<p>What is H<sub>2</sub>O &amp; why?</p>", { choices: ["Water", "Fire"], right: 1, why: "<p>It <b>isn't</b> dry.</p>", points: 3 }));
  assert.ok(!isSkipped(q));
  assert.deepEqual([q.prompt, q.choices, q.correct, q.explanation, q.points, q.shuffle], ["What is H₂O & why?", ["Water", "Fire"], 2, "It isn't dry.", 3, true]);
});

test("feedback for each answer comes with its choice; what can't come is said", () => {
  const read = (source: string) => {
    const q = one(source);
    assert.ok(!isSkipped(q));
    return q;
  };
  const q = read(item("<p>Which floats?</p>", { choices: ["Ice", "Iron", "Lead"], said: ["<p>Yes, <b>less</b> dense.</p>", "Too dense."], why: "Density." }));
  assert.deepEqual([q.feedback, q.explanation, q.warnings], [["Yes, less dense.", "Too dense.", ""], "Density.", []]);
  // What Canvas says after a right answer belongs to the right choice.
  assert.deepEqual(read(item("<p>Which?</p>", { choices: ["No", "Yes"], right: 1, well: "Well done." })).feedback, ["", "Well done."]);
  // No feedback: nothing extra is saved.
  assert.equal("feedback" in read(item("<p>Which?</p>")), false);
  // A picture in it, or feedback on a question with no choices to hold it: left out, and said.
  const pictured = read(item("<p>Which?</p>", { said: ['See <img src="$IMS-CC-FILEBASE$/a.png">', "Not this."] }));
  assert.deepEqual([pictured.feedback, pictured.warnings], [["", "Not this.", "", ""], ["Some of its feedback was left out"]]);
  const number = read(item("<p>How many?</p>", { type: "numerical_question", rules: [numberRule.exact("4")], well: "Right." }));
  assert.deepEqual(number.warnings, ["Some of its feedback was left out"]);
});

test("choices that point at each other keep their order, and so does true/false", () => {
  for (const last of ["All of the above", "None of these", "Both A and B", "A and C"]) {
    const q = one(item("<p>Which?</p>", { choices: ["x", "y", last] }));
    assert.ok(!isSkipped(q) && q.shuffle === false, last);
  }
  const tf = one(item("<p>Is it?</p>", { type: "true_false_question", choices: ["True", "False"] }));
  assert.ok(!isSkipped(tf) && tf.shuffle === false);
});

test("a question that can't come over says why, and is never half brought over", () => {
  const why = (source: string) => {
    const q = one(source);
    return isSkipped(q) ? q.reason : "came over";
  };
  assert.equal(why(item("<p>Explain</p>", { type: "formula_question", choices: [] })), "type");
  assert.equal(why(item('<p>See</p><img src="a.png">')), "picture-missing");
  assert.equal(why(item("<p>Pick</p>", { choices: ["a", '<img src="https://example.com/b.png">'] })), "picture-missing");
  assert.equal(why(item('<p>See</p><video src="a.mp4"></video>')), "picture");
  assert.equal(why(item("<p>Pick</p>", { choices: [`<img src="$IMS-CC-FILEBASE$/a.png">${"many words ".repeat(5)}<img src="$IMS-CC-FILEBASE$/b.png">`, "b"] })), "choice-pictures");
  assert.equal(why(item("<p>Pick</p>", { choices: ['<img src="$IMS-CC-FILEBASE$/a.png"> and <img src="$IMS-CC-FILEBASE$/b.png">', "b"] })), "came over");
  // A picture with no file shows nothing in Canvas either.
  assert.equal(why(item('<p>See</p><img style="opacity: 0.2">')), "came over");
  assert.equal(why(item(`<p>Many</p>${'<img src="$IMS-CC-FILEBASE$/a.png">'.repeat(21)}`)), "too-many-pictures");
  assert.equal(why(item('<p>x</p><img class="equation_image" data-equation-content="\\begin{matrix}a\\end{matrix}">')), "formula");
  // K6: a question about a passage comes over here; read-course.ts gives it its passage, or leaves it behind.
  assert.equal(why(item("<p>About it</p>", { passage: true })), "came over");
  assert.equal(why(item("<p>Just text</p>", { type: "text_only_question", choices: [] })), "text-block");
  assert.equal(why(item("<p> </p>")), "no-text");
  assert.equal(why(item(`<p>${"long ".repeat(2000)}</p>`)), "too-long");
  assert.equal(why(item("<p>".repeat(60_000))), "too-long");
  assert.equal(why(item("<p>x</p>", { choices: ["a", " "] })), "blank-choice");
  assert.equal(why(item("<p>x</p>", { choices: ["a"] })), "choices");
  // K1: up to 20 choices come over; 21 don't.
  assert.equal(why(item("<p>x</p>", { choices: [..."abcdefg"] })), "came over");
  assert.equal(why(item("<p>x</p>", { choices: [..."abcdefghijklmnopqrst"] })), "came over");
  assert.equal(why(item("<p>x</p>", { choices: [..."abcdefghijklmnopqrstu"] })), "choices");
  assert.equal(why(item("<p>x</p>", { right: [0, 1] })), "answer");
  assert.equal(why(item("<p>x</p>", { right: [] })), "answer");
  // K2: Multiple answers with a right set that can't be read.
  assert.equal(why(item("<p>x</p>", { type: "multiple_answers_question", right: [0, 1] })), "answers");
  assert.equal(why(multipleAnswers("<p>x</p>", ["a", "b"], [])), "answers");
  for (const reason of ["type", "picture", "formula", "passage", "text-block", "no-text", "too-long", "blank-choice", "choices", "answer", "answers", "blanks", "number-answer", "picture-missing", "too-many-pictures", "choice-pictures"] as const) {
    assert.ok(skipGroup({ type: "essay_question", reason }).length > 10);
  }
});

test("number answers: every form Canvas writes comes over, sig figs and units off", () => {
  const key = (rules: string[]) => {
    const q = one(numerical("<p>How many?</p>", rules, { why: "<p>Count them.</p>", points: 2 }));
    assert.ok(!isSkipped(q), JSON.stringify(q));
    assert.deepEqual([q.choices, q.correct, q.explanation, q.points, q.shuffle], [[], 0, "Count them.", 2, false]);
    assert.deepEqual([q.number!.sig_figs, q.number!.unit, q.number!.unit_aliases], [null, null, []]);
    return q.number!.answers;
  };
  assert.deepEqual(key([numberRule.exact("6")]), [{ kind: "exact", written: "6" }]);
  assert.deepEqual(key([numberRule.margin("12.5", "12", "13")]), [{ kind: "absolute", written: "12.5", tolerance: "0.5" }]);
  assert.deepEqual(key([numberRule.margin("0.25", "0.24750", "0.25250")]), [{ kind: "absolute", written: "0.25", tolerance: "0.0025" }]);
  assert.deepEqual(key([numberRule.precision("2.5", "2.45", "2.55")]), [{ kind: "absolute", written: "2.5", tolerance: "0.05" }]);
  assert.deepEqual(key([numberRule.range("1", "3")]), [{ kind: "range", low: "1", high: "3" }]);
  assert.deepEqual(key([numberRule.range("4", "4")]), [{ kind: "exact", written: "4" }]);
  // Big and small numbers in e-notation, and more than one right answer.
  assert.deepEqual(key([numberRule.exact("6.02E+23"), numberRule.exact("-1.6e-19")]), [
    { kind: "exact", written: "6.02e23" },
    { kind: "exact", written: "-1.6e-19" },
  ]);
  // A margin that isn't the same both ways keeps its bounds.
  assert.deepEqual(key([numberRule.margin("5", "4", "7")]), [{ kind: "range", low: "4", high: "7" }]);
});

test("number answers: one that can't be read stays behind and says why", () => {
  const why = (rules: string[]) => {
    const q = one(numerical("<p>How many?</p>", rules));
    return isSkipped(q) ? q.reason : "came over";
  };
  for (const rules of [
    [],
    ['<varequal respident="response1">six</varequal>'],
    [numberRule.range("3", "1")],
    [numberRule.margin("9", "1", "3")],
    ['<not><varequal respident="response1">6</varequal></not>'],
    [numberRule.exact("6"), numberRule.exact("x")],
    Array.from({ length: 11 }, (_, i) => numberRule.exact(String(i))),
    [numberRule.exact("1".repeat(70))],
  ]) {
    assert.equal(why(rules), "number-answer", JSON.stringify(rules));
  }
  assert.equal(canvasNumberSpec([]), null);
  assert.match(skipGroup({ type: "numerical_question", reason: "number-answer" }), /right answer couldn't be read/);
});

test("pictures come over as marker lines: in the question, a choice and the explanation", () => {
  const q = one(
    item('<p>Which flask?</p><p><img src="$IMS-CC-FILEBASE$/Uploaded%20Media/flasks.png?canvas_=1" alt="Three  flasks"></p><p>Look closely.</p>', {
      choices: ['<img src="%24IMS-CC-FILEBASE%24/Uploaded Media/a.png">', "B"],
      why: '<p>See</p><img src="$IMS-CC-FILEBASE$/why.png">',
    }),
  );
  assert.ok(!isSkipped(q));
  const [prompt, choice, why] = q.pictures!;
  assert.deepEqual(
    q.pictures!.map((p) => [p.file, p.alt]),
    [["web_resources/Uploaded Media/flasks.png", "Three flasks"], ["web_resources/Uploaded Media/a.png", ""], ["web_resources/why.png", ""]],
  );
  assert.equal(q.prompt, `Which flask?\n\n[[picture:${prompt.id}]]\n\nLook closely.`);
  assert.equal(q.choices[0], `[[picture:${choice.id}]]`);
  assert.equal(q.explanation, `See\n\n[[picture:${why.id}]]`);
  // The same question read again: the same ids.
  const again = item('<p>Which flask?</p><img src="$IMS-CC-FILEBASE$/flasks.png">');
  assert.deepEqual(one(again), one(again));
  assert.notEqual(pictureId("aq1", 1), pictureId("aq1", 2));
  assert.notEqual(pictureId("aq1", 1), pictureId("aq2", 1));
  assert.ok(q.pictures!.every((p) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.id)));
  assert.equal(hasPictures(q.prompt), true);
});

test("an explanation with a video or formula is left out, its pictures too, and the question still comes", () => {
  const q = one(item("<p>x</p>", { why: '<p>See</p><img src="$IMS-CC-FILEBASE$/a.png"><video src="v.mp4"></video>' }));
  assert.ok(!isSkipped(q));
  assert.equal(q.explanation, "");
  assert.equal(q.pictures, undefined);
  assert.match(q.warnings.join(), /explanation/);
});

test("a picture's place in the export: Canvas's file base only, never outside it", () => {
  assert.equal(exportFile("$IMS-CC-FILEBASE$/Uploaded Media/x.png"), "web_resources/Uploaded Media/x.png");
  assert.equal(exportFile("%24IMS-CC-FILEBASE%24/a%20b.jpg#top"), "web_resources/a b.jpg");
  assert.equal(exportFile("$IMS-CC-FILEBASE$/../secret.png"), null);
  assert.equal(exportFile("$IMS-CC-FILEBASE$/%E0%A4%A.png"), null);
  assert.equal(exportFile("https://example.com/a.png"), null);
  assert.equal(exportFile("$CANVAS_COURSE_REFERENCE$/files/1"), null);
});

test("no HTML survives in a question: scripts, handlers and frames are gone", () => {
  const r = htmlToText('<p onclick="x()">Hi</p><script>alert(1)</script><style>p{}</style><a href="javascript:x()">there</a><!-- <b>no</b> --> 2 < 3');
  assert.equal(r.text, "Hi\n\nthere 2 < 3");
  assert.equal(htmlToText('<iframe src="x">y</iframe>').media, true);
  assert.equal(htmlToText("&lt;script&gt;alert(1)&lt;/script&gt;").text, "<script>alert(1)</script>"); // shown as text, as typed
  assert.equal(htmlToText("<script>never closed").text, "");
});

test("formulas: simple ones are written out, unknown ones are never guessed", () => {
  assert.equal(latexToText("\\frac{18.0\\text{ g}}{1\\text{ mol}}"), "(18.0 g)/(1 mol)");
  assert.equal(latexToText("6.02\\times10^{23}"), "6.02×10²³");
  assert.equal(latexToText("H_2O \\rightarrow X^{2+}"), "H₂O → X²⁺");
  for (const unknown of ["\\begin{matrix}1\\end{matrix}", "\\frac{1}", "a}", "\\sqrt[3]{x}", "{".repeat(100), "x".repeat(5000)]) assert.equal(latexToText(unknown), null, unknown.slice(0, 20));
});

// ---- The course ------------------------------------------------------------------

test("modules, banks and quizzes are read in Canvas's order", async () => {
  const course = readCourse(await open(madeUpCourse()));
  assert.equal(course.title, "Kitchen Science");
  assert.equal(course.url, "https://school.example.com/courses/42");
  assert.deepEqual(course.modules.map((m) => m.title), ["Week 1: Bread & butter", "Handouts", "Week 2: Eggs"]);
  assert.deepEqual(course.quizzes.map((q) => q.title), ["Yeast practice", "Flour practice", "Week 1 test", "Egg practice", "Essay day", "Lost quiz"]);
  assert.deepEqual(course.banks.map((b) => [b.title, b.questions.length, b.skipped.length]), [["Flour", 5, 4], ["Pictures only", 0, 1], ["Sugar", 3, 0], ["Yeast", 12, 0]]);
  assert.deepEqual(course.pages.map((p) => [p.title, p.moduleTitle]), [["A page on its own", null], ["Bread notes", "Week 1: Bread & butter"]]);
  assert.deepEqual(course.assignments, [{ title: "Bake a loaf", kind: "online_upload" }]);
  assert.deepEqual([course.counts.files, course.counts.links, course.counts.headings], [1, 1, 1]);
  const test1 = course.quizzes[2];
  assert.deepEqual([test1.attempts, test1.minutes, test1.hasAccessCode, test1.oneAtATime, test1.allowBack], [1, 30, true, true, false]);
  assert.equal(course.quizzes[0].attempts, null);
});

test("an access code is never kept", async () => {
  assert.equal(JSON.stringify(await planned()).includes("sesame"), false);
});

test("only unlimited tries with no clock and no code is suggested as practice", async () => {
  const items = await planned();
  assert.deepEqual(
    items.filter((i) => i.kind === "quiz").map((i) => [i.title, i.target, i.include]),
    [["Yeast practice", "practice", true], ["Flour practice", "practice", true], ["Week 1 test", "assessment", true], ["Egg practice", "practice", true], ["Essay day", "assessment", false], ["Lost quiz", "assessment", false]],
  );
  const quiz = readCourse(await open(madeUpCourse())).quizzes[0];
  assert.equal(looksLikePractice(quiz), true);
  assert.equal(looksLikePractice({ ...quiz, minutes: 10 }), false);
  assert.equal(looksLikePractice({ ...quiz, hasAccessCode: true }), false);
  assert.equal(looksLikePractice({ ...quiz, attempts: 5 }), false);
});

test("a bank's skill goes in the unit that first uses it; a module with nothing to bring starts unticked", async () => {
  const items = await planned();
  assert.equal(find(items, "Yeast").unit_source_id, "mod1");
  assert.equal(find(items, "Sugar").unit_source_id, null);
  assert.equal(find(items, "Pictures only").include, false);
  assert.deepEqual(items.filter((i) => i.kind === "unit").map((i) => [i.title, i.include]), [["Week 1: Bread & butter", true], ["Handouts", false], ["Week 2: Eggs", true]]);
});

test("a quiz keeps its own questions, its picks and its points; what's missing is noted", async () => {
  const t = find(await planned(), "Week 1 test");
  assert.deepEqual(t.content.blocks!.map((b) => (b.kind === "question" ? [b.question.prompt, b.question.points] : [b.bankId, b.count, b.points])), [["Own question 1", 2], ["Own question 2", 1], ["bank1", 3, 2]]);
  assert.deepEqual(t.skipped.map((s) => s.type), ["formula_question"]);
  assert.deepEqual(t.notes.map((n) => n.code), ["text-blocks", "access-code"]);
});

test("instructions keep their formatting and nothing that runs", async () => {
  const cleaned = cleanInstructions(find(await planned(), "Week 1 test"));
  const html = cleaned.content.settings!.instructions;
  assert.match(html, /<strong>alone<\/strong>/);
  assert.match(html, /Good luck/);
  assert.doesNotMatch(html, /script|onerror|onclick|<img|alert/i);
  assert.ok(cleaned.notes.some((n) => n.code === "instructions-changed"));
  const huge = { ...find(await planned(), "Week 1 test") };
  huge.content = { ...huge.content, settings: { ...huge.content.settings!, instructions: "<img ".repeat(500_000) } };
  const started = Date.now();
  assert.equal(cleanInstructions(huge).content.settings!.instructions, "");
  assert.ok(Date.now() - started < 1000);
});

test("a bank that isn't in the file, or a quiz whose bank has nothing to bring, says so", async () => {
  const files = madeUpCourse().filter((f) => !/bank1\.xml/.test(f.name));
  const t = find(planCourse(readCourse(await open(files))), "Week 1 test");
  assert.ok(t.notes.some((n) => n.code === "bank-missing" && n.count === 1));
  const pictures = find(planCourse(readCourse(await open(files.filter((f) => !/bank2\.xml/.test(f.name))))), "Flour practice");
  assert.equal(pictures.include, false);
  assert.ok(pictures.notes.some((n) => n.code === "nothing-to-bring"));
});

// ---- The review and the report --------------------------------------------------------

const asItems = (items: PlannedItem[]): ImportItem[] =>
  items.map((p, i) => ({
    id: `i${i}`, kind: p.kind, sourceId: p.source_id, title: p.title, canvasTitle: p.title, unitSourceId: p.unit_source_id, include: p.include, target: p.target, rubric: p.content.rubric ?? null, preview: null,
    mergeInto: null, existingId: null, questions: p.questions, notes: p.notes, skipped: p.skipped, status: "waiting", own: (p.content.blocks ?? []).filter((b) => b.kind === "question").length, resultId: null, resultKind: null, imported: 0, role: p.content.role ?? null, files: p.content.files ?? [],
    grade: p.grade ?? null, studio: Boolean(p.content.video), note: p.content.note ?? null, url: p.content.url ?? null, table: p.content.table ?? null,
    banks: [...new Set((p.content.blocks ?? []).flatMap((b) => (b.kind === "random" ? [b.bankId] : [])))],
    pictures: p.content.pictures ?? [],
  })) as ImportItem[];

test("the review counts what will be made and which practices are short of questions", async () => {
  const items = asItems(await planned());
  // Yeast, Flour, Sugar, and the egg practice's own questions.
  // And Bread notes, the one page in a module (R5).
  assert.deepEqual(importCounts(items), { units: 2, skills: 4, practice: 3, assessments: 1, handIns: 0, videos: 0, resources: 1, syllabus: false, rubrics: 0, news: 0 });
  const sizes = skillSizes(items);
  const yeast = quizSkills(items.find((i) => i.title === "Yeast practice")!, items, sizes);
  assert.equal(yeast.ids.length, 2);
  // Flour's oven picture comes over now (P2): 5 questions, not 4.
  assert.deepEqual([yeast.short.length, yeast.ready, yeast.total], [1, false, 17]);
  const egg = quizSkills(items.find((i) => i.title === "Egg practice")!, items, sizes);
  assert.deepEqual([egg.ids.length, egg.ready, egg.total], [0, false, 2]);
  assert.equal(smallSkillGroups(items).length, 0); // one small bank in the unit: nothing to combine it with
});

test("what can't come over is grouped by why, biggest group first", async () => {
  const groups = skippedGroups(asItems(await planned()));
  // Flour's oven picture comes over now (P2); "Pictures only" points outside the export.
  assert.equal(groups.reduce((n, g) => n + g.questions.length, 0), 7);
  assert.ok(groups.every((g, i) => i === 0 || groups[i - 1].questions.length >= g.questions.length));
  assert.equal(groups.find((g) => /picture/i.test(g.why))?.questions.length, 1);
});

test("what's left to do is grouped, each thing once in its group", async () => {
  const items = asItems(await planned());
  const practices = items.filter((i) => i.target === "practice");
  practices[0].notes = [{ code: "skills-short", count: 1 }];
  practices[1].notes = [{ code: "skills-short", count: 2 }, { code: "fewer-questions", count: 3 }, { code: "bank-left-out", count: 1 }];
  practices[2].notes = [{ code: "quiz-already-here" }];
  const groups = attentionGroups(items);
  assert.deepEqual(groups.map((g) => g.title), ["2 practices can't be assigned yet", "1 quiz came over with some questions missing"]);
  assert.equal(groups[0].rows[1].detail, "2 skills to fill");
  assert.match(groups[1].rows[0].detail!, /3 questions.*1 group/);
});

test("matching, order and sort with nothing written above them get a plain question; other kinds stay behind", () => {
  const empty = "<div><div></div></div>";
  const match = one(matching(empty, [["Yeast", "Rises"], ["Salt", "Flavors"]]));
  assert.ok(!isSkipped(match));
  assert.equal(match.prompt, "Match each item with its answer.");
  assert.deepEqual(match.warnings, ["It had no question in Canvas, so STEMwise wrote “Match each item with its answer.”"]);
  const order = one(ordering(empty, ["Mix", "Knead", "Bake"]));
  assert.ok(!isSkipped(order));
  assert.equal(order.prompt, "Put these in order.");
  const own = one(matching("<p>What does each one do?</p>", [["Yeast", "Rises"], ["Salt", "Flavors"]]));
  assert.ok(!isSkipped(own));
  assert.deepEqual([own.prompt, own.warnings], ["What does each one do?", []]);
  const choice = one(item(empty, { choices: ["Yes", "No"] }));
  assert.ok(isSkipped(choice) && choice.reason === "no-text");
});

test("every note reads as a sentence, and none says a word STEMwise doesn't use", () => {
  const codes = ["empty-module", "existing-unit", "nothing-to-bring", "unused-bank", "quiz-empty", "bank-missing", "bank-left-out", "passages", "passages-come", "passage-partial", "passage-links", "passage-pictures", "passage-site", "text-blocks", "access-code", "you-grade", "click-any", "prompt-written", "explanation-left-out", "feedback-each", "feedback-left-out", "lockdown", "answers-hidden", "results-hidden", "video-file-needed", "video-questions-needed", "video-beside", "video-note-plain", "outside-tool", "section-dates", "posted-by-hand", "opened-on", "blank-page", "instructions-changed", "instructions-too-long", "no-time-limit", "fewer-questions", "skills-short", "own-skill", "added-as-drafts", "already-here", "quiz-already-here", "nothing-came", "combined-missing", "failed", "rubric-empty", "rubric-too-big", "rubric-rows-left", "rubric-levels-left", "rubric-text-cut", "rubric-rows-uncounted", "rubric-outcomes", "rubric-not-in-file", "rubric-already-here", "rubric-list-full", "rubric-sets-score", "rubric-for-feedback", "rubric-points-differ", "rubric-for-you", "news-title-cut", "news-already-here", "news-full", "news-no-period"];
  for (const code of codes) {
    for (const count of [1, 2]) {
      const said = noteText({ code, count });
      assert.ok(said, code);
      assert.match(said.text, /^[A-Z0-9].*\.$/, code);
      assert.doesNotMatch(said.text, /master|assignment/i, code);
      if (count === 1) assert.doesNotMatch(said.text, /\b1 \w+s\b(?! (isn't|aren't))/, code);
    }
  }
  assert.equal(noteText({ code: "new-skill" }), null);
});

// ---- Pictures during review (P2) ----------------------------------------------------

test("the review's pictures: read out of the export, shrunk, uploaded; missing and unusable ones say so", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const exported = new Blob([
    zip([
      { name: "imsmanifest.xml", data: "<manifest/>" },
      { name: "web_resources/Uploaded Media/flask.png", data: png },
      { name: "web_resources/notes.pdf", data: "pdf" },
      { name: "web_resources/Café.PNG", data: png },
    ]),
  ]);
  const shrunk: string[] = [];
  const uploads: string[] = [];
  const results: Record<string, unknown> = {};
  let n = 0;
  await preparePictures({
    zip: exported,
    files: ["web_resources/Uploaded Media/flask.png", "web_resources/gone.png", "web_resources/notes.pdf", "web_resources/café.png", "web_resources/broken.png"],
    teacherId: "t1",
    together: 2,
    newId: () => `id${(n += 1)}`,
    shrink: async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      assert.deepEqual([...bytes], [...png]);
      shrunk.push(`${file.name} ${file.type}`);
      return { blob: new Blob([bytes]), type: "image/webp", ext: "webp", width: 40, height: 30 };
    },
    upload: async (path) => {
      uploads.push(path);
      return true;
    },
    done: (file, result) => {
      results[file] = result;
    },
  });
  assert.deepEqual(results["web_resources/Uploaded Media/flask.png"], { path: "t1/id1.webp", width: 40, height: 30 });
  assert.deepEqual(results["web_resources/gone.png"], { problem: "missing" });
  assert.deepEqual(results["web_resources/notes.pdf"], { problem: "unusable" });
  // Another spelling of the same name still finds it.
  assert.ok("path" in (results["web_resources/café.png"] as object));
  assert.deepEqual(results["web_resources/broken.png"], { problem: "missing" });
  assert.deepEqual(shrunk.sort(), ["café.png image/png", "flask.png image/png"]);
  assert.equal(uploads.length, 2);
});

test("a picture that won't shrink can't be used; an upload that didn't arrive can be tried again", async () => {
  const exported = new Blob([zip([{ name: "web_resources/a.png", data: "not really a png" }])]);
  const one = async (shrinks: boolean, arrives: boolean) => {
    let out: unknown = "never";
    await preparePictures({
      zip: exported,
      files: ["web_resources/a.png"],
      teacherId: "t1",
      shrink: async () => {
        if (!shrinks) throw new Error("can't decode");
        return { blob: new Blob(["x"]), type: "image/jpeg", ext: "jpg", width: 1, height: 1 };
      },
      upload: async () => arrives,
      done: (_, result) => {
        out = result;
      },
    });
    return out;
  };
  assert.deepEqual(await one(false, true), { problem: "unusable" });
  assert.equal(await one(true, false), null);
  assert.match(JSON.stringify(await one(true, true)), /"path":"t1\/[0-9a-f-]{36}\.jpg"/);
});

test("the import needs the pictures of what it brings over, and of the banks its quizzes draw from", () => {
  const base = { kind: "skill" as const, include: false, banks: [] as string[], pictures: [] as string[] };
  const items = [
    { ...base, sourceId: "b1", pictures: ["web_resources/1.png"] },
    { ...base, sourceId: "b2", pictures: ["web_resources/2.png"] },
    { ...base, sourceId: "b3", include: true, pictures: ["web_resources/3.png", "web_resources/1.png"] },
    { ...base, kind: "quiz" as const, sourceId: "q1", include: true, banks: ["b1"], pictures: ["web_resources/4.png"] },
    { ...base, kind: "quiz" as const, sourceId: "q2", include: false, banks: ["b2"], pictures: ["web_resources/5.png"] },
  ];
  assert.deepEqual(neededPictures(items), ["web_resources/1.png", "web_resources/3.png", "web_resources/4.png"]);
});

test("a planned item lists its pictures' files once each", () => {
  const src = (f: string) => `<img src="$IMS-CC-FILEBASE$/${f}">`;
  const qs = [one(item(`<p>a</p>${src("x.png")}`)), one(item(`<p>b</p>${src("x.png")}${src("y.png")}`)), one(item("<p>c</p>"))];
  assert.deepEqual(pictureFiles(qs.flatMap((q) => (isSkipped(q) ? [] : [q]))), ["web_resources/x.png", "web_resources/y.png"]);
});

test("K2: a Multiple answers question comes over as All that apply, with every right choice", () => {
  for (const form of ["and", "bare"] as const) {
    const q = one(multipleAnswers("<p>Which are metals?</p>", ["Iron", "Neon", "Copper", "Sulfur", "Tin"], [0, 2, 4], { form, why: "<p>Shiny ones.</p>", points: 3 }));
    assert.ok(!isSkipped(q), form);
    assert.deepEqual(q.correctSet, [1, 3, 5]);
    assert.equal(q.correct, 1);
    assert.deepEqual(q.choices, ["Iron", "Neon", "Copper", "Sulfur", "Tin"]);
    assert.equal(q.points, 3);
    assert.equal(q.explanation, "Shiny ones.");
  }
  // One right answer is still All that apply; a one-answer question never has a set.
  const single = one(multipleAnswers("<p>Pick</p>", ["a", "b", "c"], [1]));
  assert.ok(!isSkipped(single) && single.correctSet?.join() === "2");
  const plain = one(item("<p>Pick one</p>"));
  assert.ok(!isSkipped(plain) && plain.correctSet === undefined);
  assert.match(skipGroup({ type: "multiple_answers_question", reason: "answers" }), /right answers couldn't be read/);
  assert.match(skipGroup({ type: "multiple_choice_question", reason: "choices" }), /2 to 20/);
});

// ---- K6: passages ------------------------------------------------------------

const withPassages = async () => planCourse(readCourse(await open(madeUpCourse({ extra: passageFiles() }))));

test("K6: a stimulus in a bank becomes a passage on each of its questions, in the same skill", async () => {
  const skill = find(await withPassages(), "Reading the label");
  const about = skill.content.questions!.filter((q) => q.passage);
  assert.deepEqual(about.map((q) => q.prompt), ["How much iron is in the cereal?", "Which food has more iron?"]);
  const p = about[0].passage!;
  assert.equal(p.ref, "stim1");
  assert.equal(p.title, "The cereal box");
  assert.deepEqual(about[1].passage, p);
  // The question with no passage stays as it was; the stimulus isn't a question.
  assert.deepEqual(skill.content.questions!.map((q) => q.prompt), ["How much iron is in the cereal?", "Which food has more iron?", "A question with no passage"]);
  // Rich text: the table and the other website's link stay, the equation is math,
  // the Canvas link keeps its words, the picture its description.
  assert.match(p.html, /<table>/);
  assert.match(p.html, /<a href="https:\/\/example\.com\/iron"[^>]*>a website<\/a>/);
  assert.match(p.html, /<span data-math="m = \\rho V"><\/span>/);
  assert.doesNotMatch(p.html, /CANVAS_COURSE_REFERENCE|<img|equation_images/);
  assert.match(p.html, /the iron page/);
  assert.match(p.html, /\[A cereal box\]/);
  assert.match(p.text, /Iron 45%/);
  assert.deepEqual([...p.notes].sort(), ["links", "pictures"]);
  // The formula question stays behind, so 2 of its 3 questions come over; the text block is counted.
  assert.deepEqual(skill.skipped.map((s) => [s.type, s.reason]), [["formula_question", "type"]]);
  const notes = Object.fromEntries(skill.notes.map((n) => [n.code, n]));
  assert.deepEqual(notes["passages-come"], { code: "passages-come", count: 1 });
  assert.deepEqual(notes["passage-partial"], { code: "passage-partial", text: "The cereal box", count: 2, total: 3 });
  assert.equal(noteText(notes["passage-partial"])!.text, "Passage “The cereal box”: 2 of its 3 questions came over.");
  assert.equal(notes["passage-links"].count, 1);
  assert.equal(notes["passage-pictures"].count, 1);
  assert.equal(noteText(notes["text-blocks"])!.text, "Text without a question isn't brought over yet (1 block of text).");
  assert.equal(skill.questions, 3);
});

test("K6: a stimulus in a quiz goes with its questions; a text block stays behind, counted", async () => {
  const t = find(await withPassages(), "Label test");
  const own = t.content.blocks!.flatMap((b) => (b.kind === "question" ? [b.question] : []));
  assert.deepEqual(own.map((q) => [q.prompt, q.passage?.title ?? null]), [["How much flour?", "Bread recipe"], ["How much water?", "Bread recipe"], ["The last question", null]]);
  assert.equal(t.questions, 3);
  assert.deepEqual(t.skipped, []);
  assert.deepEqual(t.notes.map((n) => [n.code, n.count]), [["passages-come", 1], ["passage-links", 1], ["text-blocks", 1]]);
  assert.match(own[0].passage!.html, /Recipe card/);
  assert.doesNotMatch(own[0].passage!.html, /<a /);
});

test("K6: a question whose passage is missing or empty stays behind, saying why; nothing else changes", async () => {
  const items = await withPassages();
  // The made-up Flour bank has a question about a passage that isn't in the file.
  const flour = find(items, "Flour");
  assert.ok(flour.skipped.some((s) => s.reason === "passage" && s.preview === "About the passage"));
  assert.equal(skipGroup({ type: "multiple_choice_question", reason: "passage" }), "Its passage couldn't come over (it's missing, only works inside Canvas, or is too long)");
  // The course without passages plans as before, apart from the bank and quiz added.
  const before = await planned();
  assert.deepEqual(items.filter((i) => i.title !== "Reading the label" && i.title !== "Label test"), before);
});

test("K6: passage HTML is cleaned to the Question level", () => {
  const { html, notes } = cleanPassageHtml(
    '<p onclick="x()">Hi <a href="$WIKI_REFERENCE$/pages/a">inside</a> <a href="https://example.org">out</a></p>' +
      '<iframe src="https://example.com/v"><p>hidden</p></iframe><script>alert(1)</script><video src="v.mp4"></video>' +
      '<img class="equation_image" src="/equation_images/x" alt="">',
  );
  assert.equal(html.includes("onclick") || html.includes("script") || html.includes("hidden") || html.includes("iframe"), false);
  assert.match(html, /inside/);
  assert.match(html, /<a href="https:\/\/example\.org\/?"[^>]*>out<\/a>/);
  assert.deepEqual([...notes].sort(), ["formula", "links", "media", "site"]);
  for (const href of ["$CANVAS_OBJECT_REFERENCE$/quizzes/1", "%24WIKI_REFERENCE%24/pages/x", "/courses/1/files/2", "pages/x", "https://school.instructure.com/courses/1"]) assert.ok(isCanvasLink(href), href);
  for (const href of ["https://example.com", "mailto:a@example.com", "#top"]) assert.ok(!isCanvasLink(href), href);
});

test("the made-up course with passages never repeats a question id, whatever was built before it", () => {
  // A repeated Canvas id is the same question to the import, so a clash
  // would leave the passage questions behind as "already here".
  const ids = (files: ZipFile[]) => files.flatMap((f) => [...String(f.data).matchAll(/<item ident="([^"]+)"/g)].map((m) => m[1]));
  const first = ids(passageFiles());
  madeUpCourse();
  item("<p>One more question built first</p>");
  assert.deepEqual(ids(passageFiles()), first, "the same ids each time");
  const all = ids(madeUpCourse({ extra: passageFiles() }));
  assert.equal(new Set(all).size, all.length);
});

// ---- The newer question types ---------------------------------------------------------

const withKinds = async (extra: ZipFile[] = []) => planCourse(readCourse(await open(madeUpCourse({ extra: [...kindsFiles(), ...extra] }))));

test("matching, order, click the picture and typed answers come over with their settings", async () => {
  const skill = find(await withKinds(), "Kitchen kinds");
  assert.deepEqual(skill.skipped, []);
  const [match, order, click, essay, choice] = skill.content.questions!;
  assert.deepEqual(match.spec, { type: "match", settings: { items: ["Whisk", "Oven"], answers: ["Beats eggs", "Bakes bread"], extra: ["Cuts onions"] } });
  assert.equal(match.partPoints, undefined);
  assert.deepEqual(order.spec, { type: "order", settings: { items: ["Mix", "Rise", "Bake"], top: "First", bottom: "Last" } });
  // Canvas gives ordering no part points.
  assert.equal(order.partPoints, false);
  assert.equal(click.pictures?.length, 1);
  assert.equal(click.prompt, "Click the oven.");
  assert.deepEqual(click.spec, {
    type: "click",
    settings: {
      picture: click.pictures![0].id,
      areas: [{ shape: "box", x: 10, y: 20, w: 30, h: 40, label: null }, { shape: "outline", points: [[50, 50], [90, 50], [70, 90]], label: null }],
      every: false,
    },
  });
  assert.deepEqual(essay.spec, { type: "written", settings: { min: 20, max: 80, spell: false, looking: "Yeast makes gas." } });
  assert.equal(choice.spec, undefined);
  assert.deepEqual(skill.notes.filter((n) => n.count).map((n) => [n.code, n.count]), [["you-grade", 1], ["click-any", 1]]);
});

test("questions the teacher grades don't count toward a practice, and a quiz of only those isn't one", async () => {
  const items = await withKinds();
  const skill = find(items, "Kitchen kinds");
  assert.equal(skillSizes(asItems(items)).get(asItems(items).find((i) => i.title === skill.title)!.id), 4);
  assert.equal(find(items, "Write it").target, "assessment");
  const t = find(items, "Kinds test");
  assert.deepEqual(t.content.blocks!.map((b) => (b.kind === "question" ? [b.question.spec?.type, b.question.points] : null)), [["match", 4], ["written", 5], ["paper", 3]]);
  assert.deepEqual(t.notes.map((n) => n.code), ["you-grade", "lockdown", "answers-hidden", "section-dates"]);
});

test("what Canvas showed afterward is read from the right fields, old quizzes and new", async () => {
  const hides = async (extra: string) => {
    const files = quiz("quizH", "Hidden", [item("<p>Q</p>")], { extra });
    return readCourse(await open(madeUpCourse({ extra: files }))).quizzes.find((q) => q.title === "Hidden")!.hides;
  };
  assert.equal(await hides(""), null);
  assert.equal(await hides("<show_correct_answers>true</show_correct_answers>"), null);
  assert.equal(await hides("<show_correct_answers>false</show_correct_answers>"), "answers");
  assert.equal(await hides("<hide_results>always</hide_results>"), "results");
  // New Quizzes always writes show_correct_answers as false; its own fields say.
  const fresh = "<calculator_type>none</calculator_type><show_correct_answers>false</show_correct_answers>";
  assert.equal(await hides(fresh), null);
  assert.equal(await hides(`${fresh}<result_view_restricted>true</result_view_restricted><display_item_response>true</display_item_response><display_item_correct_answer>false</display_item_correct_answer>`), "answers");
  assert.equal(await hides(`${fresh}<result_view_restricted>true</result_view_restricted><display_item_response>true</display_item_response><display_item_correct_answer>true</display_item_correct_answer>`), null);
  assert.equal(await hides(`${fresh}<result_view_restricted>true</result_view_restricted>`), "results");
});

test("a picture named with no ending is known by its first bytes", () => {
  assert.equal(pictureType(png(4, 4)), "image/png");
  assert.equal(pictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(pictureType(new TextEncoder().encode("GIF89a")), "image/gif");
  assert.equal(pictureType(new TextEncoder().encode("RIFF1234WEBPVP8 ")), "image/webp");
  assert.equal(pictureType(new TextEncoder().encode("<svg></svg>")), undefined);
});

test("a passage that is only a video or activity keeps it; another website becomes a link; one that only works in Canvas is left out", () => {
  const activity = cleanPassageHtml('<iframe class="x" src="https://phet.colorado.edu/sims/html/build-a-molecule/latest/build-a-molecule_en.html" width="100%"></iframe>', "Bonding");
  assert.deepEqual(activity, { html: '<div data-embed="phet" data-id="build-a-molecule" data-title="Bonding" data-aspect="4:3"></div>', notes: [] });
  // PBS doesn't let other websites show its pages.
  const pbs = cleanPassageHtml('<iframe src="https://www.pbslearningmedia.org/asset/made-up-activity/EN/"></iframe>', "Bonding");
  assert.deepEqual([pbs.html.includes("data-embed"), pbs.html.includes('href="https://www.pbslearningmedia.org/asset/made-up-activity/EN/"'), pbs.notes], [false, true, ["site"]]);
  const video = cleanPassageHtml('<p>Watch</p><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=30" title="A clip"></iframe>');
  assert.match(video.html, /data-embed="youtube" data-id="dQw4w9WgXcQ" data-title="A clip".*data-start="30"/);
  const site = cleanPassageHtml('<iframe src="https://example.com/tool?a=1&amp;b=2"></iframe>', "A tool");
  assert.match(site.html, /<a href="https:\/\/example\.com\/tool\?a=1&amp;b=2"[^>]*>A tool<\/a>/);
  assert.deepEqual(site.notes, ["site"]);
  assert.deepEqual(cleanPassageHtml('<iframe src="/courses/1/external_tools/retrieve?x=1"></iframe>'), { html: "", notes: ["media"] });
});

test("a choice of two pictures becomes one picture that names both files", async () => {
  const q = one(item("<p>Pick</p>", { choices: ['<img src="$IMS-CC-FILEBASE$/a.png"> and <img src="$IMS-CC-FILEBASE$/b.png">', "b"] }));
  assert.ok(!isSkipped(q));
  assert.equal(q.pictures?.length, 1);
  assert.equal(q.choices[0], `[[picture:${q.pictures![0].id}]]`);
  assert.deepEqual(joinedPieces(q.pictures![0].file!), [{ kind: "file", name: "web_resources/a.png" }, { kind: "words", text: "and" }, { kind: "file", name: "web_resources/b.png" }]);
  assert.equal(joinedPieces("web_resources/a.png"), null);

  // The browser's step: both files are read, joined, shrunk and uploaded once; one missing leaves it out.
  const exported = new Blob([zip([{ name: "web_resources/a.png", data: png(4, 4) }, { name: "web_resources/b.png", data: png(8, 4) }])]);
  const results: Record<string, unknown> = {};
  const joins: string[] = [];
  const gone = "web_resources/a.png<+><and<+>web_resources/gone.png";
  await preparePictures({
    zip: exported,
    files: [q.pictures![0].file!, gone],
    teacherId: "t1",
    newId: () => "id1",
    join: async (pieces) => {
      joins.push(pieces.map((p) => (typeof p === "string" ? p : (p as File).name)).join(" "));
      return new File([new Uint8Array(png(12, 4))], "joined.png", { type: "image/png" });
    },
    shrink: async () => ({ blob: new Blob(["x"]), type: "image/webp", ext: "webp", width: 12, height: 4 }),
    upload: async () => true,
    done: (file, result) => {
      results[file] = result;
    },
  });
  assert.deepEqual(joins, ["a.png and b.png"]);
  assert.deepEqual(results, { [q.pictures![0].file!]: { path: "t1/id1.webp", width: 12, height: 4 }, [gone]: { problem: "missing" } });
});
