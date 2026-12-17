// Unit videos: the pure rules in lib/videos.ts and the link check in
// lib/video-lookup.ts (docs/unit-videos-design.md).
import test from "node:test";
import assert from "node:assert/strict";
import {
  clampSeek,
  formatTime,
  furthestAfter,
  lengthLabel,
  LINK_HELP,
  parseTime,
  parseVideoLink,
  parseVideoTab,
  playRange,
  titleFromFile,
  trimProblem,
  videoSettingsNotDefault,
  videoSettingsSummary,
  videoStatusTag,
  watchButtonLabel,
  watchedSoFar,
  watchLength,
  WatchTracker,
} from "@/lib/videos";
import { DRIVE_NOTE, EMBEDDING_OFF, FILE_NOTE, lookupVideo, NOT_CHECKED, NOT_FOUND, type FetchText } from "@/lib/video-lookup";

const link = (input: string) => {
  const r = parseVideoLink(input);
  assert.ok(r.ok, `expected ${input} to parse`);
  return r.link;
};
const error = (input: string) => {
  const r = parseVideoLink(input);
  assert.ok(!r.ok, `expected ${input} to be refused`);
  return r.error;
};

test("YouTube links in every common shape become one standard link", () => {
  const want = { source: "youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", providerId: "dQw4w9WgXcQ" };
  for (const input of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
    "youtube.com/watch?v=dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "  https://youtu.be/dQw4w9WgXcQ  ",
  ]) {
    assert.deepEqual(link(input), want, input);
  }
  assert.match(error("https://www.youtube.com/@somechannel"), /doesn't point to one video/);
  assert.match(error("https://www.youtube.com/watch?v=short"), /doesn't point to one video/);
});

test("Vimeo links keep the private hash when there is one", () => {
  assert.deepEqual(link("https://vimeo.com/76979871"), { source: "vimeo", url: "https://vimeo.com/76979871", providerId: "76979871" });
  assert.deepEqual(link("https://vimeo.com/76979871/abc123def"), {
    source: "vimeo",
    url: "https://vimeo.com/76979871/abc123def",
    providerId: "76979871:abc123def",
  });
  assert.deepEqual(link("https://player.vimeo.com/video/76979871?h=abc123def"), {
    source: "vimeo",
    url: "https://vimeo.com/76979871/abc123def",
    providerId: "76979871:abc123def",
  });
  assert.match(error("https://vimeo.com/channels/staffpicks"), /Vimeo link/);
});

test("Drive links become a preview link", () => {
  const want = { source: "drive", url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview", providerId: "1AbCdEfGhIjKlMnOp" };
  assert.deepEqual(link("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing"), want);
  assert.deepEqual(link("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp"), want);
  assert.match(error("https://drive.google.com/drive/folders"), /Google Drive link/);
});

test("Video files need https and .mp4 or .webm", () => {
  assert.deepEqual(link("https://example.org/clips/graphing-motion.mp4#t=3"), {
    source: "file",
    url: "https://example.org/clips/graphing-motion.mp4",
    providerId: null,
  });
  assert.equal(link("https://example.org/a.WEBM").source, "file");
  assert.match(error("http://example.org/a.mp4"), /isn't secure/);
  assert.equal(error("https://user:pw@example.org/a.mp4"), LINK_HELP);
  assert.equal(error("https://example.org:8443/a.mp4"), LINK_HELP);
  assert.equal(error("https://example.org/a.mov"), LINK_HELP);
  assert.equal(error("https://www.tiktok.com/@x/video/1"), LINK_HELP);
  assert.match(error(""), /Paste a link/);
  assert.match(error("not a link at all"), /doesn't look like a link|STEMwise can play/);
});

test("Titles from file names", () => {
  assert.equal(titleFromFile("https://example.org/clips/graphing_motion-part-2.mp4"), "graphing motion part 2");
  assert.equal(titleFromFile("https://example.org/Ohm%27s%20law.webm"), "Ohm's law");
  assert.equal(titleFromFile("nonsense"), "");
});

test("Times read and write", () => {
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(245.9), "4:05");
  assert.equal(formatTime(3723), "1:02:03");
  assert.equal(formatTime(-4), "0:00");
  assert.equal(parseTime("4:05"), 245);
  assert.equal(parseTime("1:02:03"), 3723);
  assert.equal(parseTime("245"), 245);
  assert.equal(parseTime(" "), null);
  assert.equal(parseTime("4:75"), null);
  assert.equal(parseTime("1:75:00"), null);
  assert.equal(parseTime("four"), null);
  assert.equal(lengthLabel(null), null);
  assert.equal(lengthLabel(0), null);
  assert.equal(lengthLabel(42), "42 sec");
  assert.equal(lengthLabel(725), "12 min");
});

test("Trims: the part students watch, and plain problems", () => {
  assert.deepEqual(playRange({ durationSeconds: 600, startSeconds: null, endSeconds: null }), { start: 0, end: 600 });
  assert.deepEqual(playRange({ durationSeconds: 600, startSeconds: 30, endSeconds: 300 }), { start: 30, end: 300 });
  assert.equal(watchLength({ durationSeconds: 600, startSeconds: 30, endSeconds: 300 }), 270);
  assert.equal(watchLength({ durationSeconds: null, startSeconds: 30, endSeconds: null }), null);
  assert.equal(trimProblem(null, null, null), null);
  assert.equal(trimProblem(30, 300, 600), null);
  assert.match(trimProblem(-1, null, null)!, /before the video begins/);
  assert.match(trimProblem(300, 300, null)!, /after the start/);
  assert.match(trimProblem(600, null, 600)!, /before the end of the video \(10:00\)/);
  assert.match(trimProblem(null, 700, 600)!, /only 10:00 long/);
});

test("Furthest point grows only through watched parts that join up", () => {
  // Watched 0–30, then a jump to 100–130: only 0–30 counts.
  assert.equal(furthestAfter(0, [[0, 30], [100, 130]], "watched"), 30);
  // Out of order but joined (2 s slack).
  assert.equal(furthestAfter(0, [[31.5, 60], [0, 30]], "watched"), 60);
  assert.equal(furthestAfter(0, [[33, 60], [0, 30]], "watched"), 30);
  // Free skipping: any part counts.
  assert.equal(furthestAfter(0, [[100, 130]], "free"), 130);
  // Never goes backwards.
  assert.equal(furthestAfter(90, [[0, 30]], "watched"), 90);
});

test("Seeking: never past the furthest point unless skipping is free", () => {
  const range = { start: 10, end: 300 };
  assert.deepEqual(clampSeek(50, 60, "watched", range), { to: 50, blocked: false });
  assert.deepEqual(clampSeek(61, 60, "watched", range), { to: 61, blocked: false });
  assert.deepEqual(clampSeek(200, 60, "watched", range), { to: 60, blocked: true });
  assert.deepEqual(clampSeek(200, 60, "free", range), { to: 200, blocked: false });
  assert.deepEqual(clampSeek(0, 60, "watched", range), { to: 10, blocked: false });
  assert.deepEqual(clampSeek(999, 0, "free", range), { to: 300, blocked: false });
  assert.deepEqual(clampSeek(5000, 0, "free", { start: 0, end: null }), { to: 5000, blocked: false });
});

test("WatchTracker turns the clock into watched parts", () => {
  const t = new WatchTracker();
  t.tick(0, true, 2);
  t.tick(0.5, true, 2);
  t.tick(1, true, 2);
  // A pause ends the part.
  t.tick(1.2, false, 2);
  t.tick(1.2, true, 2);
  t.tick(1.7, true, 2);
  // A jump forward starts a new part.
  t.tick(40, true, 2);
  t.tick(40.5, true, 2);
  assert.deepEqual(t.take(), [
    [0, 1],
    [1.2, 1.7],
    [40, 40.5],
  ]);
  // A part still playing continues from where it was cut.
  t.tick(41, true, 2);
  assert.deepEqual(t.take(), [[40.5, 41]]);
  // A jump back starts a new part too.
  t.tick(10, true, 2);
  t.tick(10.5, true, 2);
  assert.deepEqual(t.take(), [[10, 10.5]]);
  assert.deepEqual(t.take(), []);
});

test("Words on the student's and teacher's screens", () => {
  assert.equal(watchButtonLabel("not_started", 0, 0), "Start watching");
  assert.equal(watchButtonLabel("in_progress", 245, 0), "Keep watching from 4:05");
  assert.equal(watchButtonLabel("in_progress", 30.5, 30), "Start watching");
  assert.equal(watchButtonLabel("watched", 600, 0), "Watch again");
  assert.equal(watchedSoFar(null, { start: 0, end: 600 }), "—");
  assert.equal(watchedSoFar(245, { start: 0, end: 600 }), "4:05 of 10:00");
  assert.equal(watchedSoFar(70, { start: 30, end: null }), "Watched 0:40");
  assert.equal(parseVideoTab("settings", false), "settings");
  assert.equal(parseVideoTab("nope", false), "video");
  assert.equal(parseVideoTab(undefined, true), "periods");
  assert.deepEqual([...videoSettingsNotDefault({ skipMode: "watched", maxSpeed: 2, captionsOn: true })], []);
  assert.deepEqual([...videoSettingsNotDefault({ skipMode: "free", maxSpeed: 1.5, captionsOn: false })].sort(), [
    "captionsOn",
    "maxSpeed",
    "skipMode",
  ]);
  assert.equal(videoSettingsSummary({ skipMode: "watched", maxSpeed: 2 }), "Not graded · skip only to watched parts · up to 2×");
  assert.equal(videoStatusTag(0), "Draft");
  assert.equal(videoStatusTag(1), "Assigned · 1 period");
  assert.equal(videoStatusTag(3), "Assigned · 3 periods");
  for (const s of [videoSettingsSummary({ skipMode: "free", maxSpeed: 1 }), videoStatusTag(2), LINK_HELP]) {
    assert.doesNotMatch(s, /master/i);
  }
});

const fake =
  (status: number, body: unknown): FetchText =>
  async () => ({ ok: true, status, text: typeof body === "string" ? body : JSON.stringify(body) });

test("Link check: YouTube and Vimeo oEmbed", async () => {
  const yt = link("https://youtu.be/dQw4w9WgXcQ");
  let asked = "";
  const r = await lookupVideo(yt, async (u) => {
    asked = u;
    return { ok: true, status: 200, text: JSON.stringify({ title: "  Graphing \n motion ", thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" }) };
  });
  assert.match(asked, /^https:\/\/www\.youtube\.com\/oembed\?format=json&url=https%3A%2F%2Fwww\.youtube\.com%2Fwatch%3Fv%3DdQw4w9WgXcQ$/);
  assert.deepEqual(r, {
    ok: true,
    link: yt,
    title: "Graphing motion",
    thumbnailUrl: "https://i.ytimg.com/vi/x/hq.jpg",
    durationSeconds: null,
    embeddable: true,
    note: null,
  });

  const vm = link("https://vimeo.com/76979871");
  const v = await lookupVideo(vm, fake(200, { title: "Waves", thumbnail_url: "http://not-https.example/x.jpg", duration: 125.4 }));
  assert.ok(v.ok);
  assert.equal(v.durationSeconds, 125);
  assert.equal(v.thumbnailUrl, null);

  assert.deepEqual(await lookupVideo(yt, fake(401, "")), { ok: false, error: EMBEDDING_OFF });
  assert.deepEqual(await lookupVideo(vm, fake(403, "")), { ok: false, error: EMBEDDING_OFF });
  assert.deepEqual(await lookupVideo(yt, fake(404, "")), { ok: false, error: NOT_FOUND });
  assert.deepEqual(await lookupVideo(yt, fake(400, "")), { ok: false, error: NOT_FOUND });
});

test("Link check: can't reach the provider → can still add it, with a note", async () => {
  const yt = link("https://youtu.be/dQw4w9WgXcQ");
  for (const f of [
    (async () => ({ ok: false, reason: "timeout" })) as FetchText,
    fake(500, ""),
    fake(200, "<html>not json"),
  ]) {
    const r = await lookupVideo(yt, f);
    assert.ok(r.ok);
    assert.equal(r.note, NOT_CHECKED);
    assert.equal(r.embeddable, false);
  }
});

test("Link check: files and Drive aren't fetched", async () => {
  const never: FetchText = async () => {
    throw new Error("should not fetch");
  };
  const f = await lookupVideo(link("https://example.org/graphing-motion.mp4"), never);
  assert.ok(f.ok);
  assert.equal(f.title, "graphing motion");
  assert.equal(f.note, FILE_NOTE);
  const d = await lookupVideo(link("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view"), never);
  assert.ok(d.ok);
  assert.equal(d.note, DRIVE_NOTE);
});
