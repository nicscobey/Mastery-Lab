// R1: embeds (docs/resources-design.md §2): every provider's patterns, the
// frame each one draws, and hostile input that must never become a frame.
import test from "node:test";
import assert from "node:assert/strict";
import { embedPageUrl, embedSandbox, embedSrc, readEmbed, readSeconds, validEmbed, type EmbedReading } from "@/lib/embeds";

const src = (input: string) => {
  const r = readEmbed(input);
  assert.equal(r.kind, "embed", `${input} → ${JSON.stringify(r)}`);
  return embedSrc((r as Extract<EmbedReading, { kind: "embed" }>).embed);
};
const card = (input: string) => {
  const r = readEmbed(input);
  assert.equal(r.kind, "link", `${input} → ${JSON.stringify(r)}`);
  return (r as Extract<EmbedReading, { kind: "link" }>).url;
};
const none = (input: string) => {
  const r = readEmbed(input);
  assert.equal(r.kind, "none", `${input} → ${JSON.stringify(r)}`);
  return (r as Extract<EmbedReading, { kind: "none" }>).error;
};

test("YouTube: every link form, the privacy-enhanced frame, start and end times", () => {
  const frame = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0";
  assert.equal(src("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), frame);
  assert.equal(src("youtu.be/dQw4w9WgXcQ"), frame);
  assert.equal(src("https://m.youtube.com/shorts/dQw4w9WgXcQ"), frame);
  assert.equal(src("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"), frame);
  assert.equal(src("https://youtu.be/dQw4w9WgXcQ?t=1m30s"), `${frame}&start=90`);
  assert.equal(src("https://www.youtube.com/embed/dQw4w9WgXcQ?start=10&end=40"), `${frame}&start=10&end=40`);
  // An end before the start is dropped.
  assert.equal(src("https://www.youtube.com/embed/dQw4w9WgXcQ?start=40&end=10"), `${frame}&start=40`);
  assert.equal(
    src('<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=abc&amp;start=5" title="Moles explained" allowfullscreen></iframe>'),
    `${frame}&start=5`,
  );
  const r = readEmbed('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Moles <b>explained</b>"></iframe>');
  assert.equal(r.kind === "embed" && r.embed.title, "Moles bexplained/b");
  assert.match(none("https://www.youtube.com/watch?v=short"), /YouTube link doesn't point to one thing/);
});

test("Vimeo, Loom and Google Drive video", () => {
  assert.equal(src("https://vimeo.com/76979871"), "https://player.vimeo.com/video/76979871");
  assert.equal(src("https://vimeo.com/76979871/abcdef1234"), "https://player.vimeo.com/video/76979871?h=abcdef1234");
  assert.equal(src('<iframe src="https://player.vimeo.com/video/76979871?h=abcdef1234&badge=0"></iframe>'), "https://player.vimeo.com/video/76979871?h=abcdef1234");
  assert.equal(src("https://www.loom.com/share/0123456789abcdef0123456789abcdef"), "https://www.loom.com/embed/0123456789abcdef0123456789abcdef");
  assert.equal(src("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing"), "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview");
  assert.equal(src("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp"), "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview");
});

test("Google Docs, Slides, Sheets, Forms and Drawings: shared and published", () => {
  const id = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";
  assert.equal(src(`https://docs.google.com/document/d/${id}/edit?usp=sharing`), `https://docs.google.com/document/d/${id}/preview`);
  // Signed in to two accounts, or through a school.
  for (const p of ["document/u/1/d", "a/school.example/document/d", "document/a/school.example/d"]) assert.equal(src(`https://docs.google.com/${p}/${id}/edit`), `https://docs.google.com/document/d/${id}/preview`, p);
  assert.equal(src(`https://docs.google.com/presentation/u/0/d/e/2PACX-${id}/pub`), `https://docs.google.com/presentation/d/e/2PACX-${id}/embed`);
  assert.equal(src(`https://docs.google.com/document/d/e/2PACX-${id}/pub`), `https://docs.google.com/document/d/e/2PACX-${id}/pub?embedded=true`);
  assert.equal(src(`https://docs.google.com/presentation/d/${id}/edit#slide=id.p`), `https://docs.google.com/presentation/d/${id}/embed`);
  assert.equal(
    src(`<iframe src="https://docs.google.com/presentation/d/e/2PACX-${id}/embed?start=false&loop=false" width="960"></iframe>`),
    `https://docs.google.com/presentation/d/e/2PACX-${id}/embed`,
  );
  assert.equal(src(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`), `https://docs.google.com/spreadsheets/d/${id}/preview`);
  assert.equal(src(`https://docs.google.com/spreadsheets/d/e/2PACX-${id}/pubhtml`), `https://docs.google.com/spreadsheets/d/e/2PACX-${id}/pubhtml?widget=true&headers=false`);
  assert.equal(src(`https://docs.google.com/forms/d/e/1FAIpQL${id}/viewform?usp=sf_link`), `https://docs.google.com/forms/d/e/1FAIpQL${id}/viewform?embedded=true`);
  assert.match(none(`https://docs.google.com/forms/d/${id}/edit`), /form's editing address/);
  assert.equal(src(`https://docs.google.com/drawings/d/${id}/edit`), `https://docs.google.com/drawings/d/${id}/preview`);
  // A short forms.gle link can't be read without visiting it: a link card.
  assert.equal(card("https://forms.gle/abc123"), "https://forms.gle/abc123");
});

test("Microsoft OneDrive and the Office viewer", () => {
  assert.equal(
    src('<iframe src="https://onedrive.live.com/embed?resid=ABC123DEF!105&authkey=!AbC-dEf&em=2" width="476"></iframe>'),
    "https://onedrive.live.com/embed?resid=ABC123DEF!105&authkey=!AbC-dEf&em=2",
  );
  assert.equal(
    src("https://view.officeapps.live.com/op/embed.aspx?src=https%3A%2F%2Fschool.example.org%2Fnotes.pptx"),
    "https://view.officeapps.live.com/op/embed.aspx?src=https%3A%2F%2Fschool.example.org%2Fnotes.pptx",
  );
  // The viewer only shows https files.
  assert.equal(card("https://view.officeapps.live.com/op/embed.aspx?src=javascript:alert(1)"), "https://view.officeapps.live.com/op/embed.aspx?src=javascript:alert(1)");
});

test("PhET, Desmos and GeoGebra", () => {
  const phet = "https://phet.colorado.edu/sims/html/build-a-molecule/latest/build-a-molecule_all.html";
  assert.equal(src("https://phet.colorado.edu/sims/html/build-a-molecule/latest/build-a-molecule_en.html"), phet);
  assert.equal(src("https://phet.colorado.edu/en/simulations/build-a-molecule"), phet);
  assert.equal(src("https://www.desmos.com/calculator/zukjgk9iry"), "https://www.desmos.com/calculator/zukjgk9iry?embed");
  assert.equal(src("https://www.desmos.com/3d/abcd1234"), "https://www.desmos.com/3d/abcd1234?embed");
  assert.equal(card("https://www.desmos.com/calculator"), "https://www.desmos.com/calculator");
  assert.equal(src("https://www.geogebra.org/m/xcvb1234"), "https://www.geogebra.org/material/iframe/id/xcvb1234");
  assert.equal(src('<iframe src="https://www.geogebra.org/material/iframe/id/xcvb1234/width/800/height/600"></iframe>'), "https://www.geogebra.org/material/iframe/id/xcvb1234");
});

test("Padlet, Canva and Quizlet", () => {
  assert.equal(src("https://padlet.com/msscience/moles-wall-a1b2c3d4e5f6"), "https://padlet.com/embed/a1b2c3d4e5f6");
  assert.equal(src('<iframe src="https://padlet.com/embed/a1b2c3d4e5f6" frameborder="0"></iframe>'), "https://padlet.com/embed/a1b2c3d4e5f6");
  assert.equal(src("https://www.canva.com/design/DAFabc123/view"), "https://www.canva.com/design/DAFabc123/view?embed");
  assert.equal(src("https://www.canva.com/design/DAFabc123/shareKEY99/view?utm_content=x"), "https://www.canva.com/design/DAFabc123/shareKEY99/view?embed");
  assert.equal(src("https://quizlet.com/123456789/moles-flash-cards/"), "https://quizlet.com/123456789/flashcards/embed");
  assert.equal(src('<iframe src="https://quizlet.com/123456789/flashcards/embed?i=abc&x=1jj1"></iframe>'), "https://quizlet.com/123456789/flashcards/embed");
});

test("any other site is a link card; things that aren't web addresses are refused with what to do", () => {
  assert.equal(card("https://example.com/page?x=1"), "https://example.com/page?x=1");
  assert.equal(card('<iframe src="https://tools.example.org/widget"></iframe>'), "https://tools.example.org/widget");
  assert.equal(card("example.com"), "https://example.com/");
  assert.match(none(""), /Paste a link/);
  assert.match(none("javascript:alert(1)"), /Only web addresses/);
  assert.match(none("data:text/html,<script>alert(1)</script>"), /Only web addresses/);
  assert.match(none('<iframe src="javascript:alert(1)"></iframe>'), /Only web addresses/);
  assert.match(none("http://exa mple.com"), /doesn't look like a link/);
});

test("hostile look-alikes never become an allowlisted frame", () => {
  // A host that only starts like YouTube, user@host, an odd port, a sub-domain trick.
  assert.equal(readEmbed("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ").kind, "link");
  assert.equal(readEmbed("https://evilyoutube.com/watch?v=dQw4w9WgXcQ").kind, "link");
  assert.equal(readEmbed("https://www.youtube.com@evil.example/watch?v=dQw4w9WgXcQ").kind, "none");
  assert.equal(readEmbed("https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ").kind, "link");
  // Ids that would break out of the template are refused.
  assert.equal(readEmbed('https://www.youtube.com/embed/dQw4w9WgX"Q').kind, "none");
  assert.equal(readEmbed("https://www.desmos.com/calculator/../../evil").kind, "link");
  assert.equal(readEmbed("https://phet.colorado.edu/sims/html/a%2F..%2Fevil/latest/x.html").kind, "none");
  assert.equal(readEmbed("https://docs.google.com/document/d/abc/../../evil").kind, "none");
  // Stored data is checked again before drawing: a tampered id draws nothing.
  assert.equal(embedSrc({ provider: "youtube", id: "dQw4w9WgXcQ\"><script>", title: "", aspect: "16:9", start: null, end: null }), null);
  assert.equal(embedSrc({ provider: "phet", id: "../evil", title: "", aspect: "4:3", start: null, end: null }), null);
  assert.equal(validEmbed({ provider: "evil", id: "x" }), false);
  assert.equal(validEmbed({ provider: "__proto__", id: "x" }), false);
  assert.equal(validEmbed({ provider: "office", id: "ov:javascript%3Aalert(1)" }), false);
});

test("times, the 'open in a new tab' page and the sandbox", () => {
  assert.equal(readSeconds("90"), 90);
  assert.equal(readSeconds("1m30s"), 90);
  assert.equal(readSeconds("1:02:03"), 3723);
  assert.equal(readSeconds("soon"), null);
  assert.equal(readSeconds("999999"), null);
  const yt = readEmbed("https://youtu.be/dQw4w9WgXcQ?t=42");
  assert.ok(yt.kind === "embed");
  assert.equal(embedPageUrl(yt.embed), "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s");
  assert.doesNotMatch(embedSandbox(yt.embed), /allow-top-navigation/);
  assert.match(embedSandbox({ provider: "forms" }), /allow-forms/);
});

test("text that isn't an address is refused the same way in every browser", () => {
  for (const t of ["not a link", "https://not a link", "youtube watch", "https://localhost/x", "https://%20/"]) {
    const r = readEmbed(t);
    assert.equal(r.kind, "none", t);
  }
  assert.equal(readEmbed("example.com/page").kind, "link");
});

test("PBS LearningMedia doesn't let other websites show its pages, so they stay links", () => {
  for (const at of ["asset/made-up-int-bonding/EN/", "resource/abc/bonding/"]) {
    assert.equal(readEmbed(`<iframe src="https://www.pbslearningmedia.org/${at}"></iframe>`).kind, "link", at);
  }
});
