// Finding your way (docs/wayfinding-design.md): the way back, the lit tab and
// menu item, browser tab names and Recent.
import assert from "node:assert/strict";
import test from "node:test";
import { arrive, isFullScreen, kindOf, menuUnder, nameOf, recentLine, stopName, tabTitle, tabUnder, withoutPages, withRecent, worthListing, type Recent, type Stop } from "../way";

const hrefs = (way: Stop[]) => way.map((s) => s.href);
const go = (...steps: [string, Parameters<typeof arrive>[2]][]) => steps.reduce<Stop[]>((way, [href, how]) => arrive(way, href, how), []);

test("links add up; the menu and tabs start over", () => {
  assert.deepEqual(hrefs(go(["/", "fresh"], ["/needs-attention", "link"], ["/classes/c/students/s", "link"])), ["/", "/needs-attention", "/classes/c/students/s"]);
  assert.deepEqual(hrefs(go(["/", "fresh"], ["/needs-attention", "link"], ["/classes/c/grades", "fresh"])), ["/classes/c/grades"]);
});

test("a link to the page before goes back to it", () => {
  assert.deepEqual(hrefs(go(["/", "fresh"], ["/needs-attention?class=c", "link"], ["/classes/c/students/s", "link"], ["/needs-attention?class=c", "link"])), ["/", "/needs-attention?class=c"]);
  // Further back it's a new visit: the page before is still the way back.
  assert.deepEqual(hrefs(go(["/", "fresh"], ["/a", "link"], ["/b", "link"], ["/", "link"])), ["/", "/a", "/b", "/"]);
});

test("filters change the page's address, not the way", () => {
  assert.deepEqual(hrefs(go(["/", "fresh"], ["/classes/c/grades", "link"], ["/classes/c/grades?unit=u", "same"])), ["/", "/classes/c/grades?unit=u"]);
});

test("the next student, a save and a delete take the page's place", () => {
  assert.deepEqual(hrefs(go(["/list", "fresh"], ["/s/1", "link"], ["/s/2", "same"])), ["/list", "/s/2"]);
  assert.deepEqual(hrefs(go(["/units", "fresh"], ["/practice/new", "link"], ["/practice/1", "same"])), ["/units", "/practice/1"]);
  // Deleted from its edit page: back on the list, wherever that was on the way.
  assert.deepEqual(hrefs(go(["/", "fresh"], ["/units", "link"], ["/practice/1", "link"], ["/practice/1/edit", "link"], ["/units", "same"])), ["/", "/units"]);
});

test("the browser's Back and Forward keep each page's own way", () => {
  const list = go(["/", "fresh"], ["/list", "link"]);
  const student = arrive(list, "/s/1", "link");
  assert.deepEqual(hrefs(arrive(student, "/list", "back", list)), ["/", "/list"]);
  assert.deepEqual(hrefs(arrive(list, "/s/1", "back", student)), ["/", "/list", "/s/1"]);
  assert.deepEqual(hrefs(arrive(student, "/elsewhere", "back")), ["/elsewhere"]);
});

test("the way doesn't grow forever", () => {
  const way = Array.from({ length: 40 }, (_, i) => `/p/${i}`).reduce<Stop[]>((w, h) => arrive(w, h, "link"), []);
  assert.equal(way.length, 12);
  assert.equal(way.at(-1)!.href, "/p/39");
});

test("the class is named when it's another one", () => {
  const stop = { href: "/classes/b/grades", name: "Grades", classId: "b", className: "Biology", y: 0 };
  assert.equal(stopName(stop, { classId: "b" }), "Grades");
  assert.equal(stopName(stop, { classId: "c" }), "Grades, Biology");
  assert.equal(stopName({ ...stop, name: "Home", classId: null, className: null }, { classId: "c" }), "Home");
});

test("names", () => {
  assert.equal(tabTitle("Lena Ortiz", "Chemistry"), "Lena Ortiz · Chemistry · STEMwise");
  assert.equal(tabTitle("My work", null), "My work · STEMwise");
  assert.equal(nameOf("/", "Good morning, Sam"), "Home");
  assert.equal(nameOf("/my-work", "  My\n work "), "My work");
});

test("the tab a page belongs under", () => {
  for (const [path, tab] of [
    ["/classes/c", "first"],
    ["/classes/c/grades", "grades"],
    ["/classes/c/students/s", "students"],
    ["/classes/c/periods", "students"],
    ["/classes/c/practice/r", "units"],
    ["/classes/c/practice/r/periods/p", "units"],
    ["/classes/c/practice/r/periods/p/students/s", "students"],
    ["/classes/c/skills", "skills"],
    ["/classes/c/skills/k", "units"],
    ["/classes/c/work", "work"],
    ["/tests/t", "work"],
    ["/family/s/classes/c", "first"],
    ["/family/s/classes/c/grades", "grades"],
    ["/family/s/classes/c/read/resource/r", "first"],
  ]) assert.equal(tabUnder(path), tab, path);
});

test("full-screen pages have no tabs", () => {
  assert.ok(isFullScreen("/classes/c/hand-ins/h/grade"));
  assert.ok(isFullScreen("/classes/c/practice/r/preview"));
  assert.ok(!isFullScreen("/classes/c/tests/t/periods/p/grade"));
  assert.ok(!isFullScreen("/classes/c/grades"));
});

test("the menu item a page belongs under", () => {
  assert.equal(menuUnder("/needs-attention", true), "/");
  assert.equal(menuUnder("/tests/t", false), "/classes");
  assert.equal(menuUnder("/labs/density", true), "/library");
  assert.equal(menuUnder("/labs/density", false), "/classes");
  assert.equal(menuUnder("/labs/density/attempts/a", true), "/classes");
  assert.equal(menuUnder("/profile", true), null);
});

test("Recent", () => {
  assert.equal(kindOf("/classes/c/students/s"), "Student");
  assert.equal(kindOf("/classes/c/grades"), null);
  assert.equal(kindOf("/labs/titration"), "Lab");
  assert.equal(kindOf("/labs/lesson-mole-ratios"), "Lesson");
  assert.equal(kindOf("/labs/titration/attempts/a"), "Report");
  for (const path of ["/classes/c/students/s", "/classes/c/grades", "/tests/t", "/labs/titration", "/labs/lesson-mole-ratios", "/library/gas-laws", "/family/s/classes/c"]) assert.ok(worthListing(path), path);
  for (const path of ["/", "/classes", "/classes/c", "/library", "/profile", "/needs-attention", "/classes/c/practice/new", "/classes/c/skills/k/edit", "/attempts/a", "/tests/t/practice", "/labs", "/labs/titration/lab", "/family/s", "/family/s/classes"])
    assert.ok(!worthListing(path), path);
  const page = (href: string): Recent => ({ href, name: href, kind: null, className: null });
  const list = ["/1", "/2", "/3", "/2?unit=u", "/4", "/5", "/6", "/7", "/8", "/9", "/10"].reduce<Recent[]>((l, h) => withRecent(l, page(h)), []);
  assert.deepEqual(list.map((r) => r.href), ["/10", "/9", "/8", "/7", "/6", "/5", "/4", "/2?unit=u", "/3"]);
  const left = withoutPages(["/classes/c/tests/t?tab=questions", "/classes/c/tests/t/periods/p", "/classes/c/tests/t2", "/classes/c/units"].map(page), ["/classes/c/tests/t"]);
  assert.deepEqual(left.map((r) => r.href), ["/classes/c/tests/t2", "/classes/c/units"]);
  assert.equal(recentLine({ href: "/x", name: "Lena Ortiz", kind: "Student", className: "Chemistry" }), "Student, Chemistry");
});
