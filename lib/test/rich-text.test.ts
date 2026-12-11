// The rich-text sanitizer (lib/rich-text.ts): only the allowed tags and
// attributes survive, whatever is pasted or sent.
import test from "node:test";
import assert from "node:assert/strict";
import { plainToRichText, richTextToPlain, safeImageUrl, safeLinkUrl, sanitizeRichText as s } from "../rich-text";

test("allowed formatting is kept; synonyms are mapped", () => {
  assert.equal(
    s("<p><b>Bold</b>, <i>italic</i>, <u>under</u>, H<sub>2</sub>O, x<sup>2</sup></p>"),
    "<p><strong>Bold</strong>, <em>italic</em>, <u>under</u>, H<sub>2</sub>O, x<sup>2</sup></p>",
  );
  assert.equal(s("<div>One</div><div>Two<br>three</div>"), "<p>One</p><p>Two<br>three</p>");
  assert.equal(s("<h2>Title</h2>"), "<p>Title</p>");
  assert.equal(s("<ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>"), "<ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>");
});

test("loose text gets a paragraph; tags are closed", () => {
  assert.equal(s("Hello <strong>there"), "<p>Hello <strong>there</strong></p>");
  assert.equal(s("a < b and c > d & e"), "<p>a &lt; b and c &gt; d &amp; e</p>");
  assert.equal(s("<li>orphan item</li>"), "<p>orphan item</p>");
  assert.equal(s("<ul>loose<li>x</li></ul>"), "<ul><li>loose</li><li>x</li></ul>");
  assert.equal(s("<p>one<p>two"), "<p>one</p><p>two</p>");
});

test("a space between two inline pieces is kept (the editor's caret helper in between), not between blocks", () => {
  assert.equal(s("<p><b>bold</b> <i>italic</i></p>"), "<p><strong>bold</strong> <em>italic</em></p>");
  assert.equal(s("<p><b>bold</b>\u200b <i>italic</i>\u200b <u>under</u></p>"), "<p><strong>bold</strong> <em>italic</em> <u>under</u></p>");
  assert.equal(s("<p>one</p> <p>two</p>"), "<p>one</p><p>two</p>");
  assert.equal(s("<ul> <li>a</li> <li>b</li> </ul>"), "<ul><li>a</li><li>b</li></ul>");
});

test("scripts, handlers and dangerous links never survive", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
    '<a href="  java\nscript:alert(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    "<svg><script>alert(1)</script></svg>",
    "<style>body{display:none}</style>",
    '<p onclick="alert(1)" style="color:red">x</p>',
    '<iframe src="https://evil.example"></iframe>',
    "<<script>script>alert(1)<</script>/script>",
    '<a href="https://ok.example" onmouseover="alert(1)">x</a>',
    "<img src='https://ok.example/a.png' onload='alert(1)'>",
    "<!--<script>alert(1)</script>-->",
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    '<img src="http://insecure.example/a.png">',
  ];
  for (const a of attacks) {
    const out = s(a);
    assert.doesNotMatch(out, /<script|onerror|onclick|onload|onmouseover|javascript:|data:|<svg|<style|<iframe|style=|http:\/\//i, `${a} → ${out}`);
    // Every tag in the output is one we allow.
    for (const tag of out.match(/<\/?([a-z0-9]+)/g) ?? []) {
      assert.match(tag, /^<\/?(p|br|strong|em|u|sub|sup|ul|ol|li|a|img)$/, `${a} → ${out}`);
    }
  }
  assert.equal(s("<script>alert(1)</script>Safe"), "<p>Safe</p>");
  assert.equal(s("<<script>x</script>b"), "<p>&lt;b</p>");
});

test("links and images are rebuilt with only safe attributes", () => {
  assert.equal(
    s('<a href="https://example.com/a?b=1&amp;c=2" title="t" class="x">site</a>'),
    '<p><a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">site</a></p>',
  );
  assert.equal(
    s('<a href="mailto:teacher@school.org">mail</a>'),
    '<p><a href="mailto:teacher@school.org" target="_blank" rel="noopener noreferrer">mail</a></p>',
  );
  assert.equal(
    s('<img src="https://example.com/beaker.png" alt="A &quot;beaker&quot;" width="900">'),
    '<p><img src="https://example.com/beaker.png" alt="A &quot;beaker&quot;"></p>',
  );
  assert.equal(s('<a href="https://a.example">x <a href="https://b.example">y</a></a>'), '<p><a href="https://a.example/" target="_blank" rel="noopener noreferrer">x y</a></p>');
  assert.equal(safeLinkUrl("javascript:alert(1)"), null);
  assert.equal(safeLinkUrl("ftp://x.example"), null);
  assert.equal(safeImageUrl("http://x.example/a.png"), null);
  assert.equal(safeImageUrl("https://x.example/a.png"), "https://x.example/a.png");
});

test("empty and messy input; what Google Docs pastes", () => {
  assert.equal(s(""), "");
  assert.equal(s(null), "");
  assert.equal(s("<p><br></p><p> </p><strong></strong>"), "");
  assert.equal(s("<p>x<br><br></p>"), "<p>x</p>");
  // The editor's invisible caret helpers never reach what's saved.
  assert.equal(s("<p>H<sub>2</sub>\u200bO</p>"), "<p>H<sub>2</sub>O</p>");
  const docs =
    '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38"><span style="font-weight:700">Read</span><span> the lab first.</span></p><ul><li dir="ltr"><p dir="ltr"><span>Goggles on</span></p></li></ul></b>';
  assert.equal(s(docs), "<p><strong>Read</strong> the lab first.</p><ul><li>Goggles on</li></ul>");
  // The same text sanitized twice doesn't change.
  for (const html of ["<p>a <strong>b</strong></p>", docs, "x<ul><li>y</li></ul>z"]) {
    assert.equal(s(s(html)), s(html));
  }
});

test("plain text both ways", () => {
  assert.equal(plainToRichText("Line one\nLine <two> & three"), "<p>Line one</p><p>Line &lt;two&gt; &amp; three</p>");
  assert.equal(richTextToPlain("<p>H<sub>2</sub>O &amp; <strong>NaCl</strong></p><ul><li>a</li><li>b</li></ul>"), "H2O & NaCl\na\nb");
  assert.equal(richTextToPlain('<p><img src="https://x.example/a.png" alt="beaker"></p>'), "beaker");
  assert.equal(richTextToPlain("<p><br></p>"), "");
});
