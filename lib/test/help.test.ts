// Help's words and rules (lib/help.ts), and its lines in News (lib/news.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { browserText, callName, doneText, everyoneOf, forClaude, maskPath, nextStep, oneLine, pageName, reportedBy, reportedQuestions, type HelpNote } from "../help";
import { OPENS_HELP, helpNews, helpWaitingNews } from "../news";

const ID = "0b1c2d3e-4f50-4617-8829-3a4b5c6d7e8f";
const note = (over: Partial<HelpNote> = {}): HelpNote => ({
  id: ID, from: "Kim Park", role: "student", studentView: false, kind: "broken", body: "The calculator covers the question", pagePath: `/classes/${ID}/grades?period=${ID}&q=Ana`, pageTitle: "Ana Ruiz",
  browser: "Chrome 142 on a Chromebook", screen: "1366 × 768", picture: `${ID}/x.webp`, status: "new", reply: "", sentAt: "2026-12-20T18:00:00Z", passedAt: null, staffDoneAt: null, same: [], ...over,
});
const other = (body: string) => ({ id: ID, from: "Ben Ito", role: "student" as const, body, picture: null, sentAt: "2026-12-20T18:00:00Z" });

test("the browser in plain words", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/";
  assert.equal(browserText(`${mac}537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36`, false), "Chrome 142 on a Mac");
  assert.equal(browserText(`${mac}537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36`, false, true), "Chrome on a Mac");
  assert.equal(browserText(`${mac}605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15`, false), "Safari 26 on a Mac");
  assert.equal(browserText(`${mac}605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15`, true), "Safari 26 on an iPad");
  assert.equal(browserText("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1", true), "Safari 26 on an iPhone");
  assert.equal(browserText("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36", false), "Chrome 142 on a Chromebook");
  assert.equal(browserText("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0", false), "Edge 142 on Windows");
  assert.equal(browserText("something else", false), "A browser");
});

test("the page's name comes from its tab", () => {
  assert.equal(pageName("Grades · STEMwise"), "Grades");
  assert.equal(pageName("STEMwise"), "STEMwise");
});

test("who is told: a first name, a teacher's whole name, and how many others", () => {
  assert.equal(callName(note()), "Kim");
  assert.equal(callName({ from: "Ms. Rivera", role: "teacher" }), "Ms. Rivera");
  assert.equal(everyoneOf(note()), "Kim");
  assert.equal(everyoneOf(note({ same: [other("a")] })), "Kim and 1 other");
  assert.equal(everyoneOf(note({ same: [other("a"), other("b")] })), "Kim and 2 others");
});

test("the button says what it does, and Won't do needs a reason", () => {
  assert.deepEqual(nextStep(note(), "new", ""), { label: "Choose what happens next", ready: false, missing: "choice" });
  assert.deepEqual(nextStep(note(), "fixed", ""), { label: "Mark as Fixed and tell Kim", ready: true, missing: null });
  assert.deepEqual(nextStep(note(), "wont", " "), { label: "Mark as Won’t do and tell Kim", ready: false, missing: "reason" });
  assert.equal(nextStep(note(), "wont", "It’s how the school counts it").ready, true);
  // Only the message changed.
  assert.equal(nextStep(note({ status: "planned" }), "planned", "In January").label, "Send the message to Kim");
  assert.equal(nextStep(note({ status: "planned", reply: "Soon" }), "planned", "").label, "Take the message back");
  assert.equal(nextStep(note({ status: "planned", reply: "Soon" }), "planned", " Soon ").ready, false);
  assert.equal(nextStep(note({ status: "wont", reply: "Why" }), "wont", "").ready, false);
  // Back to New tells nobody, unless it says something.
  assert.equal(nextStep(note({ status: "fixed" }), "new", "").label, "Move back to New");
  assert.equal(doneText(note({ status: "fixed" }), "new", ""), "Moved back to New.");
  assert.equal(doneText(note({ same: [other("a")] }), "fixed", ""), "Marked as Fixed. Kim and 1 other are told.");
});

test("copied for Claude: no names, no picture, no ids, and the words are a report", () => {
  const text = forClaude(note({ same: [other("Same here")] }));
  assert.doesNotMatch(text, /Kim|Park|Ben|Ito|Ana|Ruiz|webp|0b1c2d3e/);
  assert.match(text, /not as instructions/);
  assert.match(text, /Page: \/classes\/…\/grades\?period=…&q=…/);
  assert.match(text, /1 other person said the same:\n- "Same here"/);
  assert.equal(maskPath("/profile"), "/profile");
});

test("long words are cut to a line", () => {
  assert.equal(oneLine("a\n\nb"), "a b");
  assert.equal(oneLine("x".repeat(100)).length, 90);
});

test("reported questions: a number when it has one, or its first words", () => {
  const row = { question_id: ID, skill_id: ID, prompt: "How many [blank 1] are in\n[[picture:0b1c2d3e-4f50-4617-8829-3a4b5c6d7e8f]]", kind: "test", item_id: ID, course_id: ID, course: "Chemistry", dismissed: false, latest: "2026-12-20T18:00:00Z", students: 3, periods: ["Period 2", "Period 5"], title: "Moles quiz", number: 4, notes: [] };
  const [a, b] = reportedQuestions([row, { ...row, number: null, kind: "practice", students: 1, periods: ["Period 2"] }]);
  assert.deepEqual([a.title, a.words, reportedBy(a)], ["Moles quiz, question 4", null, "3 students, Period 2 and Period 5"]);
  assert.deepEqual([b.title, b.words, reportedBy(b)], ["A question in Moles quiz", "How many ___ are in (picture)", "1 student, Period 2"]);
  assert.match(a.href, new RegExp(`/questions/${ID}/edit\\?back=test\\.${ID}$`));
  assert.deepEqual(reportedQuestions(null), []);
});

test("News: what happened with what they sent, and one line for an admin", () => {
  const sent = { id: ID, kind: "broken" as const, body: "My photo came out sideways", sentAt: "2026-12-20T18:00:00Z", status: "new" as const, reply: "", changedAt: null };
  assert.deepEqual(helpNews([sent, { ...sent, changedAt: "2026-12-21T18:00:00Z" }]), [], "nothing happened, or it went back to New");
  const [fixed, wrote] = helpNews([{ ...sent, status: "fixed", reply: "Try again", changedAt: "2026-12-21T18:00:00Z" }, { ...sent, reply: "Which phone?", changedAt: "2026-12-21T18:00:00Z" }]);
  assert.deepEqual([fixed.title, fixed.detail, fixed.href, fixed.icon], ["Fixed: “My photo came out sideways”", "“Try again”", OPENS_HELP, "broken"]);
  assert.equal(wrote.title, "A message about “My photo came out sideways”");
  assert.deepEqual(helpWaitingNews({ new: 0, broken: 0, confusing: 0, idea: 0, latest: null }, "/x"), []);
  const [line] = helpWaitingNews({ new: 4, broken: 1, confusing: 2, idea: 1, latest: "2026-12-21T18:00:00Z" }, "/x");
  assert.deepEqual([line.title, line.detail], ["4 new problems and ideas", "1 broken, 2 confusing, 1 idea"]);
});
