// R2: what can be uploaded, how a stored file sits in rich text, and how it's drawn.
import test from "node:test";
import assert from "node:assert/strict";
import { fileUploadProblem, sha256Hex, storageText, storedType } from "../content-files";
import { contentFileIds } from "../content-files-data";
import { renderRich } from "../rich-render";
import { richToPlain, sanitizeRich } from "../rich-text-levels";

const ID = "11111111-2222-4333-8444-555555555555";
const ID2 = "66666666-7777-4888-9999-aaaaaaaaaaaa";

test("allowed files are stored as their type; browsers that give no type are read by the ending", () => {
  assert.equal(storedType({ type: "application/pdf", name: "lab.pdf" }), "application/pdf");
  assert.equal(storedType({ type: "", name: "data.CSV" }), "text/csv");
  assert.equal(storedType({ type: "application/octet-stream", name: "notes.docx" }), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(storedType({ type: "application/x-msdownload", name: "setup.exe" }), null);
});

test("refused: SVG, HTML and programs, empty files and anything over 100 MB, each saying what to do", () => {
  for (const f of [
    { type: "image/svg+xml", name: "logo.svg", size: 10 },
    { type: "text/html", name: "page.html", size: 10 },
    { type: "", name: "run.exe", size: 10 },
  ]) assert.match(fileUploadProblem(f) ?? "", /can't store that kind of file/);
  assert.match(fileUploadProblem({ type: "application/pdf", name: "a.pdf", size: 0 }) ?? "", /empty/);
  assert.match(fileUploadProblem({ type: "video/mp4", name: "a.mp4", size: 100 * 1024 * 1024 + 1 }) ?? "", /larger than 100 MB/);
  assert.equal(fileUploadProblem({ type: "video/mp4", name: "a.mp4", size: 100 * 1024 * 1024 }), null);
});

test("the storage line reads plainly", () => {
  assert.equal(storageText(0), "nothing of 10 GB used");
  assert.equal(storageText(2.5 * 1024 * 1024), "2.5 MB of 10 GB used");
  assert.equal(storageText(2.1 * 1024 * 1024 * 1024), "2.1 GB of 10 GB used");
});

test("the hash is the hex SHA-256 of the bytes", async () => {
  assert.equal(await sha256Hex(new TextEncoder().encode("abc").buffer as ArrayBuffer), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("Full keeps a stored picture and a file card by id only; links and stray attributes are dropped", () => {
  const html = `<div data-file-picture="${ID}" data-alt="A flask" data-caption="Before" data-size="medium" data-width="800" data-height="600" src="https://evil.test/x.png" onclick="x()"></div><div data-file="${ID2}" data-name="Lab sheet.pdf" data-bytes="20480" data-mime="application/pdf" href="javascript:x"></div>`;
  assert.equal(
    sanitizeRich(html, "full"),
    `<div data-file-picture="${ID}" data-alt="A flask" data-caption="Before" data-size="medium" data-width="800" data-height="600"></div><div data-file="${ID2}" data-name="Lab sheet.pdf" data-bytes="20480" data-mime="application/pdf"></div>`,
  );
  // A bad id, size or type never gets through as given.
  assert.equal(sanitizeRich(`<div data-file-picture="../x" data-size="huge"></div>`, "full"), "");
  assert.match(sanitizeRich(`<div data-file-picture="${ID}" data-size="huge"></div>`, "full"), /data-size="full"/);
  assert.match(sanitizeRich(`<div data-file="${ID}" data-name="x" data-mime="text/html&quot;><script>"></div>`, "full"), /data-mime="application\/octet-stream"/);
});

test("below Full a stored file keeps only its words (question text uses question pictures)", () => {
  const html = `<div data-file-picture="${ID}" data-alt="" data-caption="The setup" data-size="full"></div><div data-file="${ID2}" data-name="Lab sheet.pdf" data-bytes="1" data-mime="application/pdf"></div>`;
  assert.equal(sanitizeRich(html, "question"), "<p>The setup</p><p>Lab sheet.pdf</p>");
  assert.equal(richToPlain(html, "full"), "The setup\nLab sheet.pdf");
  assert.deepEqual(contentFileIds(html), [ID, ID2]);
});

test("drawn: the picture from its link with its caption; the card with Open (PDF) and Download; plain messages without a link; names on paper", () => {
  const html = `<div data-file-picture="${ID}" data-alt="A flask" data-caption="Before" data-size="small" data-width="800" data-height="600"></div><div data-file="${ID2}" data-name="Lab &lt;1&gt;.pdf" data-bytes="2202010" data-mime="application/pdf"></div>`;
  const files = {
    [ID]: { url: "https://s.test/p", downloadUrl: "https://s.test/p?download", name: "p.webp", bytes: 1, mime: "image/webp" },
    [ID2]: { url: "https://s.test/f", downloadUrl: "https://s.test/f?download=Lab", name: "Lab.pdf", bytes: 2202010, mime: "application/pdf" },
  };
  const out = renderRich(html, "full", undefined, { files });
  assert.match(out, /<figure class="file-picture size-small"><img src="https:\/\/s\.test\/p" alt="A flask" width="800" height="600"[^>]*><figcaption>Before<\/figcaption><\/figure>/);
  assert.match(out, /<span class="file-kind">PDF<\/span><span class="file-name">Lab &lt;1&gt;\.pdf<\/span><span class="file-size">2\.1 MB<\/span>/);
  assert.match(out, /href="https:\/\/s\.test\/f" target="_blank" rel="noopener noreferrer" class="file-open">Open/);
  assert.match(out, /href="https:\/\/s\.test\/f\?download=Lab" class="file-download">Download/);
  const none = renderRich(html, "full");
  assert.match(none, /This picture didn't load\. Reload the page\./);
  assert.match(none, /This file can't be opened right now\. Reload the page\./);
  const paper = renderRich(html, "full", undefined, { files, print: true });
  assert.doesNotMatch(paper, /<a /);
  assert.match(paper, /\(online\)/);
});

test("a Word file is a download only: browsers can't show it", () => {
  const html = `<div data-file="${ID2}" data-name="Notes.docx" data-bytes="1000" data-mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document"></div>`;
  const out = renderRich(html, "full", undefined, { files: { [ID2]: { url: "https://s.test/f", downloadUrl: "https://s.test/d", name: "Notes.docx", bytes: 1000, mime: "x" } } });
  assert.doesNotMatch(out, /file-open/);
  assert.match(out, /<span class="file-kind">Document<\/span>/);
  assert.match(out, /file-download/);
});

// Dec 21 hand test: a picture added while the cursor was in a bulleted list
// said Saved, then was gone after a reload.
const pic = `<div data-file-picture="${ID}" data-alt="A flask" data-caption="" data-size="full" data-width="640" data-height="480"></div>`;
const card = `<div data-file="${ID2}" data-name="Lab.pdf" data-bytes="2048" data-mime="application/pdf"></div>`;
const embed = '<div data-embed="youtube" data-id="dQw4w9WgXcQ" data-title="Moles" data-aspect="16:9"></div>';
const mathBlock = '<div data-math-block="n = m/M"></div>';
const full = (html: string) => sanitizeRich(html, "full");
const keeps = (html: string, want: string, level: "short" | "question" | "full" = "full") => {
  const once = sanitizeRich(html, level);
  assert.equal(once, want);
  assert.equal(sanitizeRich(once, level), want, "saving it again changes nothing");
};

test("a picture, file, video or math block in a list item is kept, in its place", () => {
  // As the editor writes it: words in a paragraph, then the block.
  for (const x of [pic, card, embed, mathBlock]) {
    keeps(`<ul><li><p>Look</p>${x}</li><li><p>Next</p></li></ul>`, `<ul><li>Look${x}</li><li>Next</li></ul>`);
    keeps(`<ol><li><p>Look</p>${x}<p>then write</p></li></ol>`, `<ol><li>Look${x}then write</li></ol>`);
  }
  // Nothing else in the item, two in a row, and one before a nested list.
  keeps(`<ul><li><p></p>${pic}</li></ul>`, `<ul><li>${pic}</li></ul>`);
  keeps(`<ul><li><p>Both</p>${pic}${card}</li></ul>`, `<ul><li>Both${pic}${card}</li></ul>`);
  keeps(`<ul><li><p>a</p>${pic}<ul><li><p>b</p>${card}</li></ul></li></ul>`, `<ul><li>a${pic}<ul><li>b${card}</li></ul></li></ul>`);
});

test("a picture in a checklist item, between items, inside bold, or nested too deep is kept", () => {
  keeps(
    `<ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>Goggles</p>${pic}</div></li></ul>`,
    `<ul data-type="taskList"><li data-checked="true">Goggles${pic}</li></ul>`,
  );
  keeps(`<ul><li>a</li>${pic}<li>b</li></ul>`, `<ul><li>a</li><li>${pic}</li><li>b</li></ul>`);
  assert.ok(full(`<ul><li><b>${pic}</b></li></ul>`).includes(pic));
  const deep = "<ul><li>x".repeat(7) + pic + "</li></ul>".repeat(7);
  assert.equal(full(deep).split(pic).length, 2, "there once");
});

test("a table, box, quote or collapsible in a list item keeps its shape at Full; below, its words", () => {
  const table = "<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr></tbody></table>";
  const box = '<div class="box box-tip"><p>tip</p></div>';
  const details = "<details><summary>Show</summary><p>hidden</p></details>";
  for (const x of [table, box, details, "<blockquote><p>said</p></blockquote>"]) keeps(`<ul><li><p>See</p>${x}</li></ul>`, `<ul><li>See${x}</li></ul>`);
  assert.equal(sanitizeRich(`<ul><li><p>See</p>${table}</li></ul>`, "short"), "<ul><li>See<br>a<br>b</li></ul>");
  assert.equal(richToPlain(`<ul><li>See${table}</li></ul>`), "See\na | b");
});

test("below Full, a stored file in a list item keeps its words, and a video is a link", () => {
  assert.equal(sanitizeRich(`<ul><li>See${card}</li></ul>`, "question"), "<ul><li>See<br>Lab.pdf</li></ul>");
  assert.match(sanitizeRich(`<ul><li>See${embed}</li></ul>`, "short"), /^<ul><li>See<br><a href="https:[^"]*"[^>]*>Moles<\/a><\/li><\/ul>$/);
});

test("a picture in a list item is drawn, and counts as used (so clean-up never removes it)", () => {
  const html = `<ul><li>Look${pic}</li></ul>`;
  const files = { [ID]: { url: "https://x.example/p", downloadUrl: null, name: "p.png", bytes: 10, mime: "image/png" } };
  assert.match(renderRich(html, "full", undefined, { files }), /<li>Look<figure class="file-picture size-full"><img src="https:\/\/x\.example\/p" alt="A flask"/);
  assert.deepEqual(contentFileIds(html), [ID]);
});
