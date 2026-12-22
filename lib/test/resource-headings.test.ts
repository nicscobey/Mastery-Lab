import { strict as assert } from "node:assert";
import { test } from "node:test";
import { headingsOf, withHeadingIds } from "@/lib/resource-headings";

test("every h2 and h3 gets an id, and the contents list matches them", () => {
  const html = withHeadingIds('<h2>Moles</h2><p>x</p><h3 class="a">Molar <strong>mass</strong></h3><h4>not this</h4><h2 id="old">A &amp; B</h2>');
  assert.match(html, /<h2 id="section-1" tabindex="-1">Moles<\/h2>/);
  assert.match(html, /<h3 class="a" id="section-2" tabindex="-1">/);
  assert.doesNotMatch(html, /id="old"/);
  assert.deepEqual(headingsOf(html), [
    { level: 2, text: "Moles", id: "section-1" },
    { level: 3, text: "Molar mass", id: "section-2" },
    { level: 2, text: "A & B", id: "section-3" },
  ]);
});

test("an empty heading keeps its number but isn't listed", () => {
  const html = withHeadingIds("<h2></h2><h2>Two</h2>");
  assert.deepEqual(headingsOf(html), [{ level: 2, text: "Two", id: "section-2" }]);
});

test("no headings: an empty list", () => {
  assert.deepEqual(headingsOf(withHeadingIds("<p>Just words</p>")), []);
});
