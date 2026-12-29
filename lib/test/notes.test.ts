import assert from "node:assert/strict";
import { test } from "node:test";
import {
  copyUrl, editUrl, forStudents, frameUrl, givenWords, hasAnswers, NOBODY, partStatus, partList, pdfUrl, periodNames, playUrl, presentHref, presentUrl, readGoogleLink, readUrl, readVideoLink, sharingFrom, sharingUrl,
  studentsStuck, toParts, toVideos, videoCheckUrl, videoSharingFrom, videoStatus, videoStuck, watchUrl, notYetWords, seenWords, whoIsSet, whoWords,
  type GoogleFile, type NotePartRow, type NotesPart, type NotesVideo, type VideoRef,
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
  assert.equal(givenWords(["b"], periods), "Period 2 has the answer key");
  assert.equal(givenWords(["a", "b"], periods), "Every period has the answer key");
  assert.equal(givenWords(["a"], periods.slice(0, 1)), "Period 1 has the answer key");
  assert.equal(notYetWords([], periods), "", "nobody has it: nothing to compare");
  assert.equal(notYetWords(["a", "b"], periods), "");
  assert.equal(notYetWords(["b"], periods), "Period 1 doesn’t have it yet");
  assert.equal(notYetWords(["b"], [...periods, { id: "c", label: "Period 3" }]), "Periods 1 and 3 don’t have it yet");
});

test("which periods have what, in words", () => {
  const periods = [{ id: "a", label: "Period 1" }, { id: "b", label: "Period 2" }, { id: "c", label: "Period 3" }];
  const all = ["a", "b", "c"];
  assert.deepEqual(whoIsSet({ waits: [], given: [] }, periods), { handout: all, answers: [] });
  assert.deepEqual(whoIsSet({ waits: ["b"], given: ["b", "c"] }, periods), { handout: ["a", "c"], answers: ["c"] }, "one that waits has nothing");
  assert.equal(whoWords(NOBODY, periods), "Hidden from students");
  assert.equal(whoWords({ handout: all, answers: [] }, periods), "Every period has the handout");
  assert.equal(whoWords({ handout: all, answers: all }, periods), "Every period has the answer key");
  assert.equal(whoWords({ handout: all, answers: ["b"] }, periods), "Every period has the handout, and Period 2 has the answer key");
  assert.equal(whoWords({ handout: ["a", "b"], answers: ["b"] }, periods), "Only Periods 1 and 2 have the handout, and Period 2 has the answer key");
  assert.equal(whoWords({ handout: ["b"], answers: ["b"] }, periods), "Only Period 2 has these notes, with the answer key");
  assert.equal(seenWords({ handout: all, answers: [] }, periods), "Students can see them");
  assert.equal(seenWords({ handout: ["a", "c"], answers: [] }, periods), "Only Periods 1 and 3 can see them");
  assert.equal(seenWords(NOBODY, periods), "No period can see them yet");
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
  assert.equal(partList(parts), "Slides, answer key");
  assert.equal(partList([]), "");
  assert.deepEqual(toParts(null), []);
});

const video = (text: string): VideoRef => {
  const r = readVideoLink(text);
  assert.ok("video" in r, `${text}: ${"error" in r ? r.error : ""}`);
  return r.video;
};

test("a video's link from each site is read, and every address built from its id", () => {
  const loom = "0123456789abcdef0123456789abcdef";
  assert.deepEqual(video(`https://drive.google.com/file/d/${ID}/view?usp=sharing`), { provider: "drive", id: ID, start: null });
  assert.deepEqual(video("https://youtu.be/dQw4w9WgXcQ?t=90"), { provider: "youtube", id: "dQw4w9WgXcQ", start: 90 });
  assert.deepEqual(video("https://vimeo.com/76979871/abc123"), { provider: "vimeo", id: "76979871:abc123", start: null });
  assert.deepEqual(video(`https://www.loom.com/share/${loom}?sid=1`), { provider: "loom", id: loom, start: null });
  const yt = video("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s");
  assert.equal(playUrl(yt), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=90");
  assert.deepEqual(video(watchUrl(yt)), yt, "its own page's address reads back the same");
  assert.equal(videoCheckUrl(yt), "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ");
  assert.equal(new URL(videoCheckUrl(video("https://vimeo.com/76979871/abc123"))!).hostname, "vimeo.com");
  assert.equal(new URL(videoCheckUrl(video(`https://www.loom.com/share/${loom}`))!).hostname, "www.loom.com");
  assert.equal(videoCheckUrl(video(`https://drive.google.com/file/d/${ID}/view`)), null, "Google Drive is asked like any file there");
});

test("a link that isn't a video says so", () => {
  const wrong = (t: string) => {
    const r = readVideoLink(t);
    assert.ok("error" in r, t);
    return r.error;
  };
  assert.match(wrong(" "), /Paste a link/);
  assert.match(wrong(`https://drive.google.com/drive/folders/${ID}`), /goes to a folder/);
  for (const t of ["https://example.com/a.mp4", `https://docs.google.com/document/d/${ID}/edit`, "https://www.youtube.com.example.com/watch?v=dQw4w9WgXcQ"]) assert.match(wrong(t), /isn’t a link to a video/, t);
  for (const t of ["https://www.youtube.com/playlist?list=PL123", "javascript:alert(1)", "my video"]) assert.ok(wrong(t));
});

test("what a video site's answer means, in words", () => {
  assert.deepEqual([200, 401, 403, 404, 400, 429, 500].map(videoSharingFrom), ["open", "closed", "closed", "missing", "missing", "unknown", "unknown"]);
  const v = (p: Partial<NotesVideo>): NotesVideo => ({ id: "v", title: "T", video: { provider: "youtube", id: "dQw4w9WgXcQ", start: null }, comesWith: "student", sharing: "open", school: false, ...p });
  assert.equal(videoStatus(v({})).text, "Students can watch this.");
  assert.match(videoStatus(v({ comesWith: "finished" })).text, /until you give them the answer key/);
  assert.match(videoStatus(v({ comesWith: "finished" }), true).text, /Periods with the answer key/);
  for (const sharing of ["closed", "missing", "unknown"] as const) assert.deepEqual([videoStatus(v({ sharing })).kind, videoStatus(v({ sharing })).fix], ["warn", true]);
  assert.equal(videoStatus(v({ sharing: "closed", school: true })).kind, "good");
  assert.equal(videoStatus(v({ sharing: "missing", school: true })).kind, "warn");
  assert.deepEqual([v({}), v({ sharing: "closed" }), v({ sharing: "closed", school: true }), v({ sharing: "missing" }), v({ sharing: "unknown" })].map(videoStuck), [false, true, false, true, false]);
});

test("videos in order, and what they mean for the notes", () => {
  const row = { title: "T", provider: "drive" as const, video_id: ID, start_seconds: null, sharing: "open" as const, school: false };
  const videos = toVideos([{ ...row, id: "b", position: 2, comes_with: "finished" }, { ...row, id: "a", position: 1, comes_with: "student" }]);
  assert.deepEqual(videos.map((v) => v.id), ["a", "b"]);
  assert.deepEqual([hasAnswers([], videos), hasAnswers([], videos.slice(0, 1)), hasAnswers([{ part: "finished" }], [])], [true, false, true]);
  assert.deepEqual([forStudents([{ part: "slides" }], []), forStudents([{ part: "slides" }], videos), forStudents([{ part: "student" }], [])], [false, true, true]);
  assert.equal(partList([{ part: "slides" }], 2), "Slides, 2 videos");
  assert.equal(partList([], 1), "1 video");
});
