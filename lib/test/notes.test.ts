import assert from "node:assert/strict";
import { test } from "node:test";
import {
  copyUrl, editUrl, frameUrl, givenWords, partStatus, partList, pdfUrl, periodNames, presentHref, presentUrl, readGoogleLink, readUrl, sharingFrom, sharingUrl, studentsStuck, toParts,
  type GoogleFile, type NotePartRow, type NotesPart,
} from "@/lib/notes";

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd";
const google = (text: string): GoogleFile => {
  const r = readGoogleLink(text);
  assert.ok("google" in r, `${text}: ${"error" in r ? r.error : ""}`);
  return r.google;
};
const error = (text: string) => {
  const r = readGoogleLink(text);
  assert.ok("error" in r, text);
  return r.error;
};

test("a link from Google's address bar or its Share button is read", () => {
  assert.deepEqual(google(`https://docs.google.com/presentation/d/${ID}/edit?usp=sharing#slide=id.p1`), { provider: "slides", id: `d:${ID}` });
  assert.deepEqual(google(`  https://docs.google.com/document/d/${ID}/edit?tab=t.0 `), { provider: "docs", id: `d:${ID}` });
  assert.deepEqual(google(`https://drive.google.com/file/d/${ID}/view?usp=drive_link`), { provider: "drive", id: ID });
});

test("anything else says what to do instead", () => {
  assert.match(error(""), /Paste the link/);
  assert.match(error(`https://drive.google.com/drive/folders/${ID}`), /goes to a folder/);
  assert.match(error("https://drive.google.com/drive/my-drive"), /goes to a folder/);
  for (const t of ["https://example.com/notes.pdf", "javascript:alert(1)", "notes", `https://docs.google.com.example.com/document/d/${ID}/edit`, `https://docs.google.com/spreadsheets/d/${ID}/edit`]) {
    assert.match(error(t), /Upload the file instead/, t);
  }
});

test("every address is built from the file's id", () => {
  const doc = google(`https://docs.google.com/document/d/${ID}/edit?x=<script>`);
  const slides = google(`https://docs.google.com/presentation/d/${ID}/edit`);
  const drive = google(`https://drive.google.com/file/d/${ID}/view`);
  assert.equal(editUrl(doc), `https://docs.google.com/document/d/${ID}/edit`);
  assert.equal(copyUrl(doc), `https://docs.google.com/document/d/${ID}/copy`);
  assert.equal(pdfUrl(doc), `https://docs.google.com/document/d/${ID}/export?format=pdf`);
  assert.equal(pdfUrl(slides), `https://docs.google.com/presentation/d/${ID}/export/pdf`);
  assert.equal(presentUrl(slides), `https://docs.google.com/presentation/d/${ID}/present`);
  assert.equal(sharingUrl(doc), `https://docs.google.com/document/d/${ID}/preview`);
  assert.equal(sharingUrl(drive), `https://drive.google.com/file/d/${ID}/view`);
  assert.equal(copyUrl(drive), null, "a PDF in Drive can't be typed in");
  assert.equal(pdfUrl(drive), null);
  for (const g of [doc, slides, drive]) for (const u of [frameUrl(g), readUrl(g), presentUrl(g)]) assert.ok(u && new URL(u).hostname.endsWith(".google.com") && !u.includes("script"), u ?? "none");
});

test("published to the web: anyone can open it, and there's no copy or PDF of it", () => {
  const web = google(`https://docs.google.com/document/d/e/2PACX-${ID}/pub`);
  assert.equal(sharingUrl(web), null);
  assert.equal(copyUrl(web), null);
  assert.equal(pdfUrl(web), null);
});

test("what Google's answer means", () => {
  assert.equal(sharingFrom(200, null), "open");
  assert.equal(sharingFrom(404, null), "missing");
  assert.equal(sharingFrom(401, null), "closed");
  assert.equal(sharingFrom(302, "https://accounts.google.com/ServiceLogin?continue=x"), "closed");
  assert.equal(sharingFrom(302, "https://accounts.google.com.example.com/"), "unknown");
  assert.equal(sharingFrom(302, "https://docs.google.com/elsewhere"), "unknown");
  assert.equal(sharingFrom(302, null), "unknown");
  assert.equal(sharingFrom(302, "https://["), "unknown");
  assert.equal(sharingFrom(429, null), "unknown");
  assert.equal(sharingFrom(500, null), "unknown");
});

const doc = google(`https://docs.google.com/document/d/${ID}/edit`);
const part = (p: Partial<NotesPart>): NotesPart => ({ part: "student", google: doc, file: null, sharing: "open", school: false, ...p });

test("only a page students need warns that it isn't shared", () => {
  assert.equal(partStatus(part({ part: "slides", sharing: "closed" })).kind, "good");
  assert.equal(partStatus(part({ sharing: "open" })).kind, "good");
  for (const p of ["student", "finished"] as const) {
    const s = partStatus(part({ part: p, sharing: "closed" }));
    assert.deepEqual([s.kind, s.fix], ["warn", true]);
    assert.equal(partStatus(part({ part: p, sharing: "closed", school: true })).kind, "good");
    assert.equal(partStatus(part({ part: p, sharing: "unknown" })).kind, "warn", "no answer is never called fine");
  }
  assert.equal(partStatus(part({ sharing: "missing", school: true })).kind, "warn", "a deleted file, whatever the school box says");
  assert.equal(partStatus(part({ google: null, file: null, sharing: null })).kind, "warn");
});

test("students are stuck only on what they're meant to open", () => {
  assert.ok(studentsStuck(part({ sharing: "closed" })));
  assert.ok(studentsStuck(part({ part: "finished", sharing: "missing" })));
  assert.ok(!studentsStuck(part({ part: "slides", sharing: "closed" })));
  assert.ok(!studentsStuck(part({ sharing: "closed", school: true })));
  assert.ok(!studentsStuck(part({ sharing: "unknown" })));
  assert.ok(!studentsStuck(part({ google: null, sharing: null })));
});

test("periods in words", () => {
  assert.equal(periodNames(["Period 2"]), "Period 2");
  assert.equal(periodNames(["Period 10", "Period 2"]), "Periods 2 and 10");
  assert.equal(periodNames(["Period 3", "Period 1", "Period 2"]), "Periods 1, 2 and 3");
  assert.equal(periodNames(["Blue", "Period 1"]), "Blue and Period 1");
  const periods = [{ id: "a", label: "Period 1" }, { id: "b", label: "Period 2" }];
  assert.equal(givenWords([], periods), "");
  assert.equal(givenWords(["b"], periods), "Period 2 has the finished page");
  assert.equal(givenWords(["a", "b"], periods), "Every period has the finished page");
  assert.equal(givenWords(["a"], periods.slice(0, 1)), "Period 1 has the finished page");
});

test("the parts come in order, and Present opens the slides", () => {
  const row = (p: Partial<NotePartRow>): NotePartRow => ({ part: "student", provider: null, google_id: null, sharing: null, school: false, content_files: null, ...p });
  const file = { id: "f", name: "a.pdf", mime: "application/pdf", bytes: "10" };
  const parts = toParts([row({ part: "finished", content_files: file }), row({ part: "slides", provider: "slides", google_id: `d:${ID}`, sharing: "closed" })]);
  assert.deepEqual(parts.map((p) => p.part), ["slides", "finished"]);
  assert.equal(parts[1].file?.bytes, 10);
  assert.equal(presentHref("n", parts), `https://docs.google.com/presentation/d/${ID}/present`);
  assert.equal(presentHref("n", toParts([row({ part: "slides", content_files: file })])), "/notes/n/slides");
  assert.equal(presentHref("n", parts.slice(1)), null);
  assert.equal(partList(parts), "Slides, finished page");
  assert.equal(partList([]), "");
  assert.deepEqual(toParts(null), []);
});
