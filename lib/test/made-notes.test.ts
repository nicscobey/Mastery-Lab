import assert from "node:assert/strict";
import test from "node:test";
import { blanksIn, emptyHandout, handoutOf, sectionsOf, slideFacts, slideForDatabase, slideLines, slideName, type Slide } from "@/lib/made-notes";
import { renderRich } from "@/lib/rich-render";
import { emptyFills, richToPlain, sanitizeRich } from "@/lib/rich-text-levels";

const slide = (s: Partial<Slide> = {}): Slide => ({ id: "a", kind: "notes", section: "", title: "", html: "", answer: "", onHandout: true, teaching: "", ...s });

test("a word to fill in keeps its formatting, and is one blank", () => {
  const html = "<p>The <span data-fill>cardiac <strong>muscle</strong></span> beats.</p>";
  assert.equal(sanitizeRich(html, "full"), html);
  assert.equal(emptyFills(html), '<p>The <span data-fill="16"></span> beats.</p>');
  assert.equal(blanksIn(html), 1);
  // Only at Full; elsewhere it's plain words.
  assert.equal(sanitizeRich(html, "question"), "<p>The cardiac <strong>muscle</strong> beats.</p>");
});

test("nothing of a word is left in the emptied copy, whatever it holds or sits in", () => {
  for (const html of [
    '<p><span data-fill="6">secret</span></p>',
    "<p><span data-fill><span data-math=\"secret^2\"></span></span></p>",
    '<p><span data-fill><a href="https://x.org/secret">secret</a> and <span class="tc-red">secret</span></span></p>',
    '<ul><li><span data-fill>secret</span></li></ul><table><tbody><tr><td><p><span data-fill>secret</span></p></td></tr></tbody></table>',
    "<h2><span data-fill>sec<span data-fill>ret</span></span></h2>",
    '<p><strong><span data-fill>secret</span></strong> <mark class="hl-yellow"><span data-fill>secret</span></mark></p>',
    "<details><summary><span data-fill>secret</span></summary><p>x</p></details>",
    "<p><span data-fill>secret",
    "<blockquote><p><b data-fill>secret</b></p></blockquote>",
  ]) {
    const out = emptyFills(html);
    assert.doesNotMatch(out, /secret|sec|ret/, html);
    assert.match(out, /data-fill="\d+"><\/span>/, html);
    // Cleaned and shown again, as the page does, the line stays.
    assert.equal(sanitizeRich(out, "full"), out);
    assert.match(renderRich(out, "full"), /fill-line/);
  }
  assert.equal(emptyFills("<p>a <span data-fill> </span>b</p>"), "<p>a b</p>");
});

test("the length of a line doesn't give a word away, and a line reads as one", () => {
  const width = (w: string) => /data-fill="(\d+)"/.exec(emptyFills(`<p><span data-fill>${w}</span></p>`))![1];
  assert.deepEqual([width("a"), width("cell"), width("tissue"), width("epithelial"), width("x".repeat(200))], ["8", "8", "8", "12", "40"]);
  assert.equal(richToPlain('<p>A <span data-fill="8"></span> is</p>'), "A ____ is");
  assert.match(renderRich("<p><span data-fill>cell</span></p>", "full"), /<span class="fill-word">cell<\/span>/);
});

test("what the database gets: cleaned, with the handout's copy, or what's wrong", () => {
  const r = slideForDatabase({ title: " A ", html: "<p><span data-fill>cell</span><script>x</script></p>", answer: "<p>Yes</p>", onHandout: false, teaching: "t", blank_html: "cell" });
  assert.deepEqual(r, { value: { title: "A", body_html: "<p><span data-fill>cell</span></p>", blank_html: '<p><span data-fill="8"></span></p>', answer_html: "<p>Yes</p>", on_handout: false, teaching: "t" } });
  assert.deepEqual(slideForDatabase({ section: "S" }), { value: { section: "S" } });
  assert.ok("error" in slideForDatabase(null));
  assert.ok("error" in slideForDatabase({ html: `<p>${"x".repeat(70_000)}</p>` }));
  assert.ok("error" in slideForDatabase({ title: "x".repeat(301) }));
});

test("the handout and the answer key make themselves from the slides", () => {
  const slides = [slide({ id: "a", section: "One", title: "T", html: "<p><span data-fill>cell</span></p>", teaching: "secret" }), slide({ id: "b", section: "One", kind: "question", title: "Q", answer: "<p>secret</p>" }), slide({ id: "c", kind: "activity", onHandout: false, title: "secret" })];
  const handout = handoutOf(slides, false);
  assert.doesNotMatch(JSON.stringify(handout), /secret|cell/);
  assert.deepEqual(handout.map((p) => p.id), ["a", "b"]);
  const key = handoutOf(slides, true);
  assert.match(JSON.stringify(key), /cell.*secret/);
  assert.deepEqual(sectionsOf([...key, { ...key[0], section: "" }, key[0]]).map((s) => [s.section, s.parts.length]), [["One", 2], ["", 1], ["One", 1]]);
  assert.equal(emptyHandout(handoutOf([slide()], false)), true);
});

test("what a slide is called, and what changed in it", () => {
  assert.equal(slideName(slide({ html: "<p>First words</p><p>More</p>" })), "First words");
  assert.equal(slideName(slide()), "Empty slide");
  assert.equal(slideFacts(slide({ kind: "activity", html: "<p><span data-fill>a</span></p>", onHandout: false })), "Activity · 1 blank · Not on the handout");
  const was = slide({ title: "T", html: "<p>A cell</p>" });
  assert.deepEqual(slideLines(was, was), []);
  assert.deepEqual(slideLines(was, { ...was, html: "<p>A <span data-fill>cell</span></p>" }), [{ label: "Slide “T”: words to fill in", was: "0", now: "1" }]);
  assert.deepEqual(slideLines(was, { ...was, onHandout: false }), [{ label: "Slide “T”: on the handout", was: "Yes", now: "No" }]);
});
