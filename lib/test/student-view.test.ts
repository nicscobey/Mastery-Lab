import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authCookieFor, isTestEmail, parseCookies, pathAfterSwitch, readView, resetSentence, safePath, signedInAs, TEST_AUTH_COOKIE, VIEW_COOKIE, viewFrom, viewTarget, writeView,
} from "@/lib/student-view";

const C = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";
const I = "33333333-3333-4333-8333-333333333333";
const view = { courseId: C, periodId: P, periods: [{ id: P, label: "Period 3" }], back: `/classes/${C}/units` };

test("the cookie reads back, plain or encoded; anything else is not student view", () => {
  assert.deepEqual(readView(writeView(view)), view);
  assert.deepEqual(readView(encodeURIComponent(writeView(view))), view);
  for (const bad of [undefined, "", "1", "{}", "%", '{"c":"x","p":"y","l":[]}']) assert.equal(readView(bad), null);
});

test("on only with both the cookie and a Test student's sign-in; otherwise the person's own", () => {
  const on = { name: VIEW_COOKIE, value: writeView(view) };
  const auth = { name: `${TEST_AUTH_COOKIE}.0`, value: "x" };
  assert.deepEqual(viewFrom([on, auth]), view);
  assert.deepEqual(authCookieFor([on, auth]), { name: TEST_AUTH_COOKIE });
  assert.equal(authCookieFor([on]), undefined);
  assert.equal(authCookieFor([auth]), undefined);
  assert.equal(authCookieFor([on, { name: `${TEST_AUTH_COOKIE}-code`, value: "x" }]), undefined);
});

test("Leave never goes to another site", () => {
  assert.equal(safePath("/classes/a?tab=x"), "/classes/a?tab=x");
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)", "/a b", null]) assert.equal(safePath(bad), "/");
});

test("browser cookies are read whole, with = in the value", () => {
  assert.deepEqual(parseCookies("a=1; b=x=y"), [{ name: "a", value: "1" }, { name: "b", value: "x=y" }]);
  assert.deepEqual(parseCookies(""), []);
});

test("each teacher page has its student page", () => {
  assert.deepEqual(viewTarget(`/classes/${C}/units`, ""), { courseId: C, periodId: null, page: "work", itemId: null });
  assert.deepEqual(viewTarget(`/classes/${C}/grades`, `?period=${P}`), { courseId: C, periodId: P, page: "grades", itemId: null });
  assert.deepEqual(viewTarget(`/classes/${C}/tests/${I}/periods/${P}`, ""), { courseId: C, periodId: P, page: "tests", itemId: I });
  assert.deepEqual(viewTarget(`/classes/${C}/practice/new`, ""), { courseId: C, periodId: null, page: "class", itemId: null });
  assert.equal(viewTarget("/classes/new", ""), null);
  assert.equal(viewTarget("/", ""), null);
});

test("Switch period keeps a class page and leaves an item's", () => {
  assert.equal(pathAfterSwitch(`/classes/${C}/grades`, C), `/classes/${C}/grades`);
  assert.equal(pathAfterSwitch("/", C), "/");
  assert.equal(pathAfterSwitch(`/tests/${I}`, C), `/classes/${C}`);
});

test("Reset says what it removes", () => {
  const none = { assessments: 0, labs: 0, practice_answers: 0, videos: 0, hand_ins: 0 };
  assert.equal(resetSentence({ ...none, assessments: 2, labs: 1, practice_answers: 14 }), "This removes 2 assessments, 1 lab and 14 practice answers, with their scores.");
  assert.equal(resetSentence({ ...none, hand_ins: 1 }), "This removes 1 hand-in, with its score.");
  assert.match(resetSentence(none), /hasn't done any work/);
});

test("Test students' addresses are told apart", () => {
  assert.equal(isTestEmail("test-student-x@test-student.invalid"), true);
  assert.equal(isTestEmail("ana@school.example"), false);
});

test("whose sign-in the browser has: whole or in parts, the Test student's in student view, null when it can't be read", () => {
  const url = (text: string) => Buffer.from(text).toString("base64url");
  const session = (sub: string) => `base64-${url(JSON.stringify({ access_token: `h.${url(JSON.stringify({ sub, name: "Zoë" }))}.s`, user: { name: "Zoë" } }))}`;
  const teacher = session("teacher-1");
  const own = { name: "sb-abc-auth-token", value: teacher };
  assert.equal(signedInAs([own]), "teacher-1");
  // Out of order, and past nine parts.
  const size = Math.ceil(teacher.length / 11);
  const parts = Array.from({ length: 11 }, (_, i) => ({ name: `sb-abc-auth-token.${i}`, value: teacher.slice(i * size, (i + 1) * size) }));
  assert.equal(signedInAs([...parts].sort((a, b) => a.name.localeCompare(b.name))), "teacher-1");
  const c = "11111111-1111-4111-8111-111111111111";
  const view = { name: VIEW_COOKIE, value: writeView({ courseId: c, periodId: c, periods: [], back: "/" }) };
  const test1 = { name: TEST_AUTH_COOKIE, value: session("test-1") };
  assert.equal(signedInAs([own, test1, view]), "test-1");
  assert.equal(signedInAs([own, test1]), "teacher-1");
  for (const bad of [[], [{ ...own, value: "" }], [{ ...own, value: "base64-!!" }], [{ name: "sb-abc-auth-token-code-verifier", value: teacher }]]) assert.equal(signedInAs(bad), null);
});
