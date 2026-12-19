import assert from "node:assert/strict";
import { test } from "node:test";
import { gmailLink, mailtoLink, MAX_LINK, messagePlan } from "@/lib/message-link";

test("Gmail: Bcc, a subject, in the teacher's own account", () => {
  const url = new URL(gmailLink(["Ana@School.org", "ben@school.org", "ana@school.org"], "Forces review", "t@school.org"));
  assert.equal(url.origin + url.pathname, "https://mail.google.com/mail/u/t%40school.org/");
  assert.equal(url.searchParams.get("view"), "cm");
  assert.equal(url.searchParams.get("bcc"), "ana@school.org,ben@school.org", "lower case, once each");
  assert.equal(url.searchParams.get("to"), null, "never To: students don't see each other");
  assert.equal(url.searchParams.get("su"), "Forces review");
  assert.ok(gmailLink(["a@b.c"], "x", null).startsWith("https://mail.google.com/mail/?view=cm"));
});

test("the email app: mailto with Bcc", () => {
  assert.equal(mailtoLink(["a@b.org", "c@d.org"], "Hi & bye"), "mailto:?bcc=a%40b.org%2Cc%40d.org&subject=Hi%20%26%20bye");
});

test("the plan: who has no email, and too many to fit in a link", () => {
  const p = messagePlan([{ name: "Ana", email: "ana@s.org" }, { name: "Ben", email: null }], "Video", null);
  assert.deepEqual(p.emails, ["ana@s.org"]);
  assert.deepEqual(p.missing, ["Ben"]);
  assert.ok(p.gmail && p.mailto && !p.tooLong);
  const none = messagePlan([{ name: "Ben", email: null }], "Video", null);
  assert.equal(none.gmail, null);
  const many = messagePlan(Array.from({ length: 120 }, (_, i) => ({ name: `S${i}`, email: `student${i}@school.example.org` })), "Video", null);
  assert.ok(many.tooLong);
  assert.equal(many.gmail, null);
  assert.equal(many.emails.length, 120);
  assert.ok(gmailLink(many.emails, "Video", null).length > MAX_LINK);
});
