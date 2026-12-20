// R1: drawing stored rich text: embeds become frames STEMwise builds, math
// goes through the renderer, and nothing a teacher typed becomes markup.
import test from "node:test";
import assert from "node:assert/strict";
import { renderRich } from "../rich-render";

test("an embed becomes a sandboxed, privacy-enhanced frame with an 'open in a new tab' link", () => {
  const out = renderRich('<div data-embed="youtube" data-id="dQw4w9WgXcQ" data-title="Moles &amp; you" data-aspect="16:9" data-start="30"></div>', "full");
  assert.match(out, /^<figure class="embed" data-provider="youtube"><div class="embed-frame aspect-16-9"><iframe /);
  assert.match(out, /src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?rel=0&amp;start=30"/);
  assert.match(out, /title="Moles &amp; you"/);
  assert.match(out, /sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"/);
  assert.match(out, /loading="lazy"/);
  assert.match(out, /<a href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&amp;t=30s" target="_blank" rel="noopener noreferrer">Can't see it\? Open it in a new tab<\/a>/);
  assert.doesNotMatch(out, /allow-top-navigation/);
});

test("a frame is only ever built from a checked template, whatever was stored", () => {
  assert.equal(renderRich('<div data-embed="youtube" data-id="dQw4w9WgXcQ&quot; onload=&quot;x"></div>', "full"), "");
  assert.equal(renderRich('<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></iframe>', "full"), "");
  const forms = renderRich('<div data-embed="forms" data-id="e:1FAIpQLSexample123456"></div>', "full");
  assert.match(forms, /sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"/);
});

test("math goes through the renderer; without one its LaTeX shows as text; never as raw HTML", () => {
  const seen: [string, boolean][] = [];
  const math = (tex: string, display: boolean) => {
    seen.push([tex, display]);
    return `<span class="katex">${tex.length}</span>`;
  };
  const out = renderRich('<p>Area <span data-math="\\pi r^2"></span></p><div data-math-block="\\ce{H2O -> H+ + OH-}"></div>', "full", math);
  assert.deepEqual(seen, [
    ["\\ce{H2O -> H+ + OH-}", true],
    ["\\pi r^2", false],
  ]);
  assert.equal(out, '<p>Area <span class="math"><span class="katex">7</span></span></p><div class="math-block"><span class="katex">20</span></div>');
  assert.equal(renderRich('<p><span data-math="<b>x</b>"></span></p>', "full"), '<p><code class="math">&lt;b&gt;x&lt;/b&gt;</code></p>');
  // A renderer that fails falls back to the LaTeX.
  assert.equal(renderRich('<p><span data-math="\\bad{"></span></p>', "full", () => null), '<p><code class="math">\\bad{</code></p>');
});

test("the level still applies: Short shows no frames", () => {
  assert.doesNotMatch(renderRich('<div data-embed="youtube" data-id="dQw4w9WgXcQ"></div>', "short"), /<iframe/);
  assert.equal(renderRich("", "full"), "");
});

test("a question picture is a button on screen (opens larger, by keyboard too) and a plain picture on paper", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const html = `<p>Look:</p><div data-picture="${id}"></div>`;
  const pictures = { [id]: { url: "https://x.test/p.webp", width: 40, height: 30, alt: "" } };
  const screen = renderRich(html, "question", undefined, { pictures, label: "Picture in the explanation" });
  assert.match(screen, /<button type="button" class="q-picture q-picture-open"[^>]*aria-label="Picture in the explanation \(open larger\)"/);
  const paper = renderRich(html, "question", undefined, { pictures, print: true, label: "Picture in the explanation" });
  assert.doesNotMatch(paper, /<button/);
  assert.match(paper, /<div class="q-picture"[^>]*><img src="https:\/\/x\.test\/p\.webp" alt="Picture in the explanation"/);
});
