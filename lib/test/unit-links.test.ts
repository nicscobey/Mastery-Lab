import assert from "node:assert/strict";
import test from "node:test";
import { cleanLinkUrl, siteName, titleFromFileName } from "@/lib/unit-links";

// U3: a Link item's address and site name, and a File item's default title.
test("a web address is kept; a bare one gets https://", () => {
  assert.deepEqual(cleanLinkUrl("  https://phet.colorado.edu/en/sims  "), { url: "https://phet.colorado.edu/en/sims" });
  assert.deepEqual(cleanLinkUrl("http://example.org/a?b=1#c"), { url: "http://example.org/a?b=1#c" });
  assert.deepEqual(cleanLinkUrl("example.com/page"), { url: "https://example.com/page" });
});

test("anything but a web address is refused in plain words, and so is Canvas", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,hi", "ftp://example.com/x", "mailto:a@b.c"]) {
    assert.deepEqual(cleanLinkUrl(bad), { error: "Use a web address that starts with https://." }, bad);
  }
  assert.deepEqual(cleanLinkUrl(""), { error: "Enter the web address." });
  assert.match((cleanLinkUrl("not a link") as { error: string }).error, /isn't a web address/);
  assert.match((cleanLinkUrl("https://myschool.instructure.com/courses/1/pages/x") as { error: string }).error, /Canvas/);
  assert.match((cleanLinkUrl(`https://example.com/${"a".repeat(2100)}`) as { error: string }).error, /too long/);
});

test("the site's name drops www.; a file's title drops its ending", () => {
  assert.equal(siteName("https://www.youtube.com/watch?v=1"), "youtube.com");
  assert.equal(siteName("https://phet.colorado.edu/x"), "phet.colorado.edu");
  assert.equal(siteName("nonsense"), "");
  assert.equal(titleFromFileName("Lab_sheet 2.pdf"), "Lab sheet 2");
  assert.equal(titleFromFileName("notes"), "notes");
});
