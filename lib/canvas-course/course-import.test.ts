import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { openCourseExport } from "@/lib/canvas-course/archive";
import { HTML_MAX, htmlToText } from "@/lib/canvas-course/html-text";
import { cleanInstructions } from "@/lib/canvas-course/job";
import { latexToText } from "@/lib/canvas-course/latex";
import { COURSE_LIMITS, CourseImportError } from "@/lib/canvas-course/limits";
import { looksLikePractice, planCourse, type PlannedItem } from "@/lib/canvas-course/plan";
import { isSkipped, readQuestion } from "@/lib/canvas-course/question";
import { readCourse } from "@/lib/canvas-course/read-course";
import { attentionGroups, importCounts, noteText, quizSkills, skillSizes, skipGroup, skippedGroups, smallSkillGroups, type ImportItem } from "@/lib/canvas-course/report";
import { slimCourseExport } from "@/lib/canvas-course/slim";
import { canvasNumberSpec } from "@/lib/canvas-number";
import { item, madeUpCourse, numberRule, numerical, zip, type ZipFile } from "@/lib/canvas-course/test/made-up-course";
import { parseXml } from "@/lib/canvas-course/xml";
import { isNeeded, safePath } from "@/lib/canvas-course/zip-directory";

const parse = (text: string) => parseXml(new TextEncoder().encode(text));
const one = (source: string) => readQuestion(parse(source));
const open = (files: ZipFile[]) => openCourseExport(zip(files));
const planned = async () => planCourse(readCourse(await open(madeUpCourse())));
const find = (items: PlannedItem[], title: string) => items.find((i) => i.title === title)!;
const refuses = (work: () => unknown, message: RegExp) =>
  assert.rejects(async () => work(), (e) => e instanceof CourseImportError && message.test(e.message));

// ---- The file ----------------------------------------------------------------

test("the browser's small copy keeps what the import reads, and no pictures, pages or files", async () => {
  const whole = zip(madeUpCourse());
  const small = new Uint8Array(await (await slimCourseExport(new Blob([whole]))).arrayBuffer());
  assert.ok(small.byteLength < whole.byteLength);
  const files = await openCourseExport(small);
  assert.ok(files.has("imsmanifest.xml") && files.has("non_cc_assessments/bank1.xml.qti"));
  assert.equal([...files.keys()].some((n) => /^(web_resources|wiki_content)\//.test(n)), false);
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
  assert.equal(why(item("<p>Explain</p>", { type: "essay_question", choices: [] })), "type");
  assert.equal(why(item('<p>See</p><img src="a.png">')), "picture");
  assert.equal(why(item("<p>Pick</p>", { choices: ["a", '<img src="b.png">'] })), "picture");
  assert.equal(why(item('<p>x</p><img class="equation_image" data-equation-content="\\begin{matrix}a\\end{matrix}">')), "formula");
  assert.equal(why(item("<p>About it</p>", { passage: true })), "passage");
  assert.equal(why(item("<p> </p>")), "no-text");
  assert.equal(why(item(`<p>${"long ".repeat(2000)}</p>`)), "too-long");
  assert.equal(why(item("<p>".repeat(60_000))), "too-long");
  assert.equal(why(item("<p>x</p>", { choices: ["a", " "] })), "blank-choice");
  assert.equal(why(item("<p>x</p>", { choices: ["a"] })), "choices");
  assert.equal(why(item("<p>x</p>", { choices: [..."abcdefg"] })), "choices");
  assert.equal(why(item("<p>x</p>", { right: [0, 1] })), "answer");
  assert.equal(why(item("<p>x</p>", { right: [] })), "answer");
  for (const reason of ["type", "picture", "formula", "passage", "no-text", "too-long", "blank-choice", "choices", "answer", "number-answer"] as const) {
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

test("an explanation with a picture is left out, and the question still comes", () => {
  const q = one(item("<p>x</p>", { why: '<p>See</p><img src="a.png">' }));
  assert.ok(!isSkipped(q));
  assert.equal(q.explanation, "");
  assert.match(q.warnings.join(), /explanation/);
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
  assert.deepEqual(course.banks.map((b) => [b.title, b.questions.length, b.skipped.length]), [["Flour", 4, 5], ["Pictures only", 0, 1], ["Sugar", 3, 0], ["Yeast", 12, 0]]);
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
  assert.deepEqual(t.skipped.map((s) => s.type), ["essay_question"]);
  assert.deepEqual(t.notes.map((n) => n.code), ["passages", "access-code"]);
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
    id: `i${i}`, kind: p.kind, sourceId: p.source_id, title: p.title, canvasTitle: p.title, unitSourceId: p.unit_source_id, include: p.include, target: p.target,
    mergeInto: null, existingId: null, questions: p.questions, notes: p.notes, skipped: p.skipped, status: "waiting", own: (p.content.blocks ?? []).filter((b) => b.kind === "question").length, resultId: null, resultKind: null, imported: 0,
    banks: [...new Set((p.content.blocks ?? []).flatMap((b) => (b.kind === "random" ? [b.bankId] : [])))],
  })) as ImportItem[];

test("the review counts what will be made and which practices are short of questions", async () => {
  const items = asItems(await planned());
  // Yeast, Flour, Sugar, and the egg practice's own questions.
  assert.deepEqual(importCounts(items), { units: 2, skills: 4, practice: 3, assessments: 1 });
  const sizes = skillSizes(items);
  const yeast = quizSkills(items.find((i) => i.title === "Yeast practice")!, items, sizes);
  assert.equal(yeast.ids.length, 2);
  assert.deepEqual([yeast.short.length, yeast.ready, yeast.total], [1, false, 16]);
  const egg = quizSkills(items.find((i) => i.title === "Egg practice")!, items, sizes);
  assert.deepEqual([egg.ids.length, egg.ready, egg.total], [0, false, 2]);
  assert.equal(smallSkillGroups(items).length, 0); // one small bank in the unit: nothing to combine it with
});

test("what can't come over is grouped by why, biggest group first", async () => {
  const groups = skippedGroups(asItems(await planned()));
  assert.equal(groups.reduce((n, g) => n + g.questions.length, 0), 8);
  assert.ok(groups.every((g, i) => i === 0 || groups[i - 1].questions.length >= g.questions.length));
  assert.equal(groups.find((g) => /picture/i.test(g.why))?.questions.length, 2);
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

test("every note reads as a sentence, and none says a word STEMwise doesn't use", () => {
  const codes = ["empty-module", "existing-unit", "nothing-to-bring", "unused-bank", "quiz-empty", "bank-missing", "bank-left-out", "passages", "access-code", "instructions-changed", "instructions-too-long", "no-time-limit", "fewer-questions", "skills-short", "own-skill", "added-as-drafts", "already-here", "quiz-already-here", "nothing-came", "combined-missing", "failed"];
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
