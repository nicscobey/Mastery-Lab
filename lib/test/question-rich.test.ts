import assert from "node:assert/strict";
import test from "node:test";
import { choicePlainFromRich, plainFromRich, richFromPlain, richHasContent, richPictureIds } from "@/lib/question-rich";
import { renderRich } from "@/lib/rich-render";
import { sanitizeRich } from "@/lib/rich-text-levels";

const ID = "0b6c1c6e-3f7e-4d0a-9a51-6a3f2b0d1c11";
const ID2 = "1b6c1c6e-3f7e-4d0a-9a51-6a3f2b0d1c22";

test("plain text becomes rich text with the same words, line breaks and pictures", () => {
  const plain = `What is the mass of 2 mol of H₂O?\nShow your work.\n[[picture:${ID}]]\n\nUse g/mol & 3 < 4.`;
  const rich = richFromPlain(plain);
  assert.equal(rich, `<p>What is the mass of 2 mol of H₂O?<br>Show your work.</p><div data-picture="${ID}"></div><p>Use g/mol &amp; 3 &lt; 4.</p>`);
  assert.deepEqual(richPictureIds(rich), [ID]);
  // And back: the plain version keeps each picture on its own line, so the database still finds it.
  assert.equal(plainFromRich(rich), `What is the mass of 2 mol of H₂O?\nShow your work.\n[[picture:${ID}]]\nUse g/mol & 3 < 4.`);
  assert.equal(richFromPlain(""), "");
  assert.equal(richFromPlain("   \n "), "");
});

test("the plain version of rich text: math as LaTeX, formatting dropped, pictures as marker lines", () => {
  const rich = `<p><strong>Find</strong> x<sub>2</sub> when <span data-math="x^2=4"></span></p><div data-picture="${ID}"></div><table><tr><th>m</th><th>n</th></tr></table>`;
  assert.equal(plainFromRich(rich), `Find x2 when x^2=4\n[[picture:${ID}]]\nm | n`);
});

test("a choice's plain version is one line, pictures still on their own line", () => {
  assert.equal(choicePlainFromRich("<p><em>H</em><sub>2</sub>O</p>"), "H2O");
  assert.equal(choicePlainFromRich(`<p>A</p><p>beaker</p><div data-picture="${ID2}"></div>`), `A beaker\n[[picture:${ID2}]]`);
});

test("picture nodes are kept by id at every level; anything else in them is dropped", () => {
  for (const level of ["short", "question", "full"] as const) {
    assert.equal(sanitizeRich(`<div data-picture="${ID}" src="https://evil.example/x.png" onerror="alert(1)">hi</div>`, level), `<div data-picture="${ID}"></div>`);
  }
  assert.equal(sanitizeRich(`<div data-picture="../../etc/passwd"></div>`, "question"), "");
  assert.equal(sanitizeRich(`<div data-picture="javascript:alert(1)"></div>`, "question"), "");
  assert.equal(sanitizeRich(`<img data-picture="${ID}">`, "question"), "");
});

test("pictures are drawn from signed links, with their shape; a missing link says so", () => {
  const html = `<p>Look:</p><div data-picture="${ID}"></div><div data-picture="${ID2}"></div>`;
  const out = renderRich(html, "question", undefined, {
    pictures: { [ID]: { url: "https://x.supabase.co/storage/v1/object/sign/q/a.png?token=t&x=\"y", width: 400, height: 300, alt: "A <balance>" } },
  });
  assert.match(out, /<img src="https:\/\/x\.supabase\.co\/storage\/v1\/object\/sign\/q\/a\.png\?token=t&amp;x=&quot;y" alt="A &lt;balance&gt;" width="400" height="300"/);
  assert.match(out, /aspect-ratio: 400 \/ 300; max-width: min\(100%, 400px\)/);
  assert.match(out, /data-testid="question-picture-failed">This picture didn't load\. Reload the page\./);
  const paper = renderRich(html, "question", undefined, { print: true, pictures: {} });
  assert.match(paper, /Picture missing\. Reload the page before printing\./);
  // With no stored size, the message gets a readable box (Dec 21 hand test: it was 4 px wide).
  assert.match(paper, /aspect-ratio: 4 \/ 3; width: min\(50%, 16rem\)/);
});

test("whether rich text says anything", () => {
  assert.equal(richHasContent("<p> </p>"), false);
  assert.equal(richHasContent(""), false);
  assert.equal(richHasContent(`<div data-picture="${ID}"></div>`), true);
  assert.equal(richHasContent('<p><span data-math="x"></span></p>'), true);
  assert.equal(richHasContent("<p>Hi</p>"), true);
});
