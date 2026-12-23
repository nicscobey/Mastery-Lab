// R1: the full editor's sanitizer, one allowlist per level
// (docs/resources-design.md §1, §1a). Old saved text must come out the same;
// hostile input must never get through at any level.
import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeRichText } from "../rich-text";
import { richToPlain, sanitizeRich, type RichLevel } from "../rich-text-levels";

const full = (h: string | null) => sanitizeRich(h, "full");
const question = (h: string) => sanitizeRich(h, "question");
const short = (h: string) => sanitizeRich(h, "short");
const LEVELS: RichLevel[] = ["short", "question", "full"];

test("text saved by today's editor comes out of Full (and Question) unchanged", () => {
  // Real shapes saved by the basic editor (instructions), already sanitized.
  const saved = [
    "<p><strong>Read</strong> the lab first.</p><ul><li>Goggles on</li></ul>",
    "<p>Find the molarity of H<sub>2</sub>SO<sub>4</sub>. Show units (mol L<sup>-1</sup>).</p>",
    '<p>Watch <a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ" target="_blank" rel="noopener noreferrer">this video</a> first.</p>',
    '<p><img src="https://example.com/beaker.png" alt="A &quot;beaker&quot;"></p>',
    "<ol><li>Step one<br>with a second line</li><li>Step <em>two</em><ul><li>nested</li></ul></li></ol>",
    "<p>a &lt; b and c &gt; d &amp; e</p><p><u>Underlined</u> and <strong><em>both</em></strong></p>",
  ];
  for (const html of saved) {
    assert.equal(sanitizeRichText(html), html, "the basic sanitizer keeps it");
    assert.equal(full(html), html, `full: ${html}`);
    assert.equal(question(html), html, `question: ${html}`);
  }
});

test("Full keeps headings, alignment, colors, strike, quotes, dividers, boxes, collapsibles, columns and checklists", () => {
  assert.equal(full("<h1>Title</h1><h2>Two</h2><h3>Three</h3><h5>Five</h5>"), "<h2>Title</h2><h2>Two</h2><h3>Three</h3><h4>Five</h4>");
  assert.equal(full('<p class="ta-center">Mid</p><h2 style="text-align: right">Right</h2>'), '<p class="ta-center">Mid</p><h2 class="ta-right">Right</h2>');
  assert.equal(
    full('<p><span class="tc-red">red</span> <mark class="hl-green">marked</mark> <s>old</s> <del>gone</del></p>'),
    '<p><span class="tc-red">red</span> <mark class="hl-green">marked</mark> <s>old</s> <s>gone</s></p>',
  );
  assert.equal(full("<blockquote><p>Quoted</p></blockquote><hr><p>after</p>"), "<blockquote><p>Quoted</p></blockquote><hr><p>after</p>");
  assert.equal(full('<div class="box box-safety"><p>Goggles <strong>on</strong></p></div>'), '<div class="box box-safety"><p>Goggles <strong>on</strong></p></div>');
  assert.equal(full("<details><summary>Show answer</summary><p>0.25 M</p></details>"), "<details><summary>Show answer</summary><p>0.25 M</p></details>");
  assert.equal(
    full('<div class="cols"><div class="col"><p>Left</p></div><div class="col"><p>Right</p></div></div>'),
    '<div class="cols"><div class="col"><p>Left</p></div><div class="col"><p>Right</p></div></div>',
  );
  // Tiptap's checklist: the checkbox is dropped, the item says if it's ticked.
  assert.equal(
    full('<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked></label><div><p>Goggles</p></div></li><li data-checked="false"><p>Apron</p></li></ul>'),
    '<ul data-type="taskList"><li data-checked="true">Goggles</li><li data-checked="false">Apron</li></ul>',
  );
});

test("tables: header cells, spans and widths kept; rows found wherever they sit; broken tables repaired", () => {
  assert.equal(
    full('<table><thead><tr><th>Trial</th><th colspan="2" data-colwidth="120">Volume</th></tr></thead><tbody><tr><td><p>1</p></td><td>10.0</td><td rowspan="1">mL</td></tr></tbody></table>'),
    '<table><tbody><tr><th><p>Trial</p></th><th colspan="2" data-colwidth="120"><p>Volume</p></th></tr><tr><td><p>1</p></td><td><p>10.0</p></td><td><p>mL</p></td></tr></tbody></table>',
  );
  // Unclosed cells and rows, as some pastes give them.
  assert.equal(full("<table><tr><td>a<td>b<tr><td>c</table>"), "<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td></tr></tbody></table>");
  assert.equal(full('<table><tr><td colspan="999" onclick="x">a</td></tr></table>'), "<table><tbody><tr><td><p>a</p></td></tr></tbody></table>");
  // A cell outside a table: just its text.
  assert.equal(full("<td>stray</td>"), "<p>stray</p>");
});

test("math: LaTeX kept as data, inline and as a block; drawn later, never trusted as HTML", () => {
  assert.equal(full('<p>Area <span data-math="\\pi r^2">ignored</span></p>'), '<p>Area <span data-math="\\pi r^2"></span></p>');
  assert.equal(full('<div data-math-block="\\ce{2H2 + O2 -> 2H2O}"></div>'), '<div data-math-block="\\ce{2H2 + O2 -&gt; 2H2O}"></div>');
  assert.equal(full('<p><span data-math="&quot;><script>alert(1)</script>"></span></p>'), '<p><span data-math="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"></span></p>');
  // Short has inline math only: a block becomes an inline one in its own paragraph.
  assert.equal(short('<div data-math-block="x^2"></div>'), '<p><span data-math="x^2"></span></p>');
});

test("embeds: stored as checked data; Question keeps videos and activities; Short none; unknown or tampered ones go", () => {
  const yt = '<div data-embed="youtube" data-id="dQw4w9WgXcQ" data-title="Moles" data-aspect="16:9" data-start="30"></div>';
  assert.equal(full(yt), yt);
  assert.equal(question(yt), yt);
  assert.equal(short(yt), '<p><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ&amp;t=30s" target="_blank" rel="noopener noreferrer">Moles</a></p>');
  const desmos = '<div data-embed="desmos" data-id="calculator:zukjgk9iry" data-aspect="4:3"></div>';
  assert.equal(full(desmos), desmos);
  assert.equal(question(desmos), desmos);
  // A page to read isn't at the Question level: a link to it, so nothing is lost.
  assert.match(question('<div data-embed="padlet" data-id="abcd1234efgh" data-aspect="doc"></div>'), /^<p><a href="https:\/\/padlet\.com\/embed\/abcd1234efgh"[^>]*>Padlet<\/a><\/p>$/);
  assert.equal(full('<div data-embed="youtube" data-id="x&quot;><script>"></div>'), "");
  assert.equal(full('<div data-embed="evil" data-id="abc"></div>'), "");
  assert.equal(full('<div data-embed="youtube" data-id="dQw4w9WgXcQ" data-aspect="999:1" data-start="-5" data-end="abc" onload="x"></div>'), '<div data-embed="youtube" data-id="dQw4w9WgXcQ" data-aspect="16:9"></div>');
  // A raw iframe never survives, at any level.
  for (const level of LEVELS) assert.equal(sanitizeRich('<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></iframe>', level), "");
});

test("links: web links rebuilt; STEMwise item links stored by id; bad ones lose the link, keep the text", () => {
  const id = "0b9f3a52-6c1d-4e8a-9a51-3f2d8c7b6a10";
  assert.equal(full(`<p><a data-item="practice:${id}" href="https://evil.example">Moles practice</a></p>`), `<p><a data-item="practice:${id}" href="/go/practice/${id}">Moles practice</a></p>`);
  assert.equal(full(`<p><a data-item="admin:${id}">x</a></p>`), "<p>x</p>");
  assert.equal(full('<p><a href="javascript:alert(1)">x</a></p>'), "<p>x</p>");
  assert.equal(short('<p><a href="https://ok.example">ok</a></p>'), '<p><a href="https://ok.example/" target="_blank" rel="noopener noreferrer">ok</a></p>');
});

test("Short and Question drop what they don't allow, keeping the words", () => {
  const rich =
    '<h2>Heading</h2><p class="ta-center"><span class="tc-red">red</span> <s>old</s></p><ol><li>one</li></ol><table><tr><td>a</td><td>b</td></tr></table><div class="box box-tip"><p>tip</p></div><details><summary>Show</summary><p>hidden</p></details><p><img src="https://x.example/a.png" alt="beaker"></p>';
  assert.equal(
    short(rich),
    "<p>Heading</p><p>red old</p><ul><li>one</li></ul><p>a | b</p><p>tip</p><p>Show</p><p>hidden</p>",
  );
  assert.equal(
    question(rich),
    '<h2>Heading</h2><p class="ta-center"><span class="tc-red">red</span> <s>old</s></p><ol><li>one</li></ol><table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr></tbody></table><div class="box box-tip"><p>tip</p></div><p>Show</p><p>hidden</p><p><img src="https://x.example/a.png" alt="beaker"></p>',
  );
});

test("pasted from Google Docs and Word: structure kept, styles turned into formatting, the rest dropped", () => {
  const docs =
    '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h2 dir="ltr"><span style="font-size:16pt">Safety</span></h2><p dir="ltr" style="line-height:1.38;text-align:center"><span style="font-weight:700">Read</span><span> the lab first.</span></p><ul><li dir="ltr"><p dir="ltr"><span style="font-style:italic">Goggles</span> on</p></li></ul></b>';
  assert.equal(full(docs), '<h2>Safety</h2><p class="ta-center"><strong>Read</strong> the lab first.</p><ul><li><em>Goggles</em> on</li></ul>');
  const word = '<p class="MsoNormal" style="mso-margin-top-alt:auto"><o:p></o:p><span style="text-decoration:line-through">wrong</span> <span lang="EN-US">right</span><o:p>&nbsp;</o:p></p>';
  assert.equal(full(word), "<p><s>wrong</s> right</p>");
});

test("hostile input never gets through, at any level", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
    '<a href=" java\nscript:alert(1)">x</a>',
    "<svg><script>alert(1)</script></svg>",
    '<p style="background:url(javascript:alert(1))">x</p>',
    '<div class="box box-note" onclick="alert(1)" style="position:fixed">x</div>',
    '<table style="x"><tr><td onmouseover="alert(1)">x</td></tr></table>',
    '<details open ontoggle="alert(1)"><summary>s</summary>x</details>',
    '<span class="tc-red tc-evil" style="color:red">x</span>',
    '<mark class="hl-yellow" onclick="x">x</mark>',
    "<<script>script>alert(1)<</script>/script>",
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<object data="https://evil.example"></object><embed src="https://evil.example">',
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    '<form action="https://evil.example"><input name="password"></form>',
    '<base href="https://evil.example/"><link rel="stylesheet" href="https://evil.example/x.css">',
    '<div data-embed="youtube" data-id="dQw4w9WgXcQ" data-title="&quot; onload=&quot;alert(1)"></div>',
  ];
  for (const level of LEVELS) {
    for (const a of attacks) {
      const out = sanitizeRich(a, level);
      assert.doesNotMatch(out, /<script|<iframe|<object|<embed|<form|<input|<base|<link|<svg|<math|javascript:|srcdoc/i, `${level}: ${a} → ${out}`);
      // No tag carries a handler or a style (text that merely mentions one is fine).
      // (Quoted values are escaped, so only what's outside them can be an attribute.)
      for (const t of out.match(/<[^>]*>/g) ?? []) assert.doesNotMatch(t.replace(/"[^"]*"/g, '""'), /\son[a-z]+=|style=/i, `${level}: ${a} → ${t}`);
      for (const tag of out.match(/<\/?([a-z0-9]+)/g) ?? []) {
        assert.match(tag, /^<\/?(p|br|strong|em|u|s|sub|sup|ul|ol|li|a|img|h[2-4]|span|mark|blockquote|hr|div|details|summary|table|tbody|tr|th|td)$/, `${level}: ${a} → ${out}`);
      }
      // Sanitizing again changes nothing.
      assert.equal(sanitizeRich(out, level), out, `${level} twice: ${a}`);
    }
  }
});

test("deep nesting, huge input and empty input stay bounded", () => {
  assert.equal(full(""), "");
  assert.equal(full(null), "");
  assert.equal(full("<p><br></p><p> </p><strong></strong>"), "");
  const deep = "<div>".repeat(500) + "deep" + "</div>".repeat(500);
  assert.equal(full(deep), "<p>deep</p>");
  const lists = "<ul><li>".repeat(10) + "x" + "</li></ul>".repeat(10);
  assert.ok((full(lists).match(/<ul>/g) ?? []).length <= 4);
});

test("plain text for previews, CSV and emails: formatting dropped, math as LaTeX, tables as rows", () => {
  assert.equal(
    richToPlain('<h2>Molarity</h2><p>Use <span data-math="c = n/V"></span>.</p><table><tr><th>n</th><th>V</th></tr><tr><td>0.1</td><td>0.4</td></tr></table><ul data-type="taskList"><li data-checked="true">Goggles</li></ul>'),
    "Molarity\nUse c = n/V .\nn | V\n0.1 | 0.4\nGoggles",
  );
});
