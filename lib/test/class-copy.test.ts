import assert from "node:assert/strict";
import test from "node:test";
import { copiedText, showCopied, sortSources, sourceSays, type CopySource, type LastCopy } from "../class-copy";

const from = (id: string, name: string, schoolYear: string): CopySource => ({ id, name, schoolYear, periods: [], items: 1, units: [{ id: "u", title: "Atoms", items: 1 }] });
const copy = (more: Partial<LastCopy>): LastCopy => ({ id: "c", from: "Chemistry", schoolYear: "2025-26", at: "2026-08-10T12:00:00Z", whole: true, withDates: true, units: 3, items: 9, dated: 0, undated: 0, news: 0, one: false, ...more });

test("the latest class with this name comes first", () => {
  const list = sortSources([from("bio", "Biology", "2026-27"), from("c24", "Chemistry", "2024-25"), from("c25", "chemistry ", "2025-26")], "Chemistry");
  assert.deepEqual(list.map((c) => c.id), ["c25", "c24", "bio"]);
  assert.equal(sourceSays(list[0], "Chemistry", true), "Your latest one with this name · 1 unit, 1 thing");
  assert.equal(sourceSays(list[2], "Chemistry", false), "1 unit, 1 thing");
});

test("after a copy: hidden until shown, and what to do about dates", () => {
  assert.equal(copiedText(copy({ dated: 4, undated: 1, news: 2 })), "Everything is hidden from students until you show it. Next, check the dates. 1 thing came without one. 2 class news posts came as drafts.");
  assert.equal(copiedText(copy({ undated: 4 })), "Everything is hidden from students until you show it. The work has no dates yet.");
  assert.equal(copiedText(copy({ units: 1 })), "The unit is hidden from students until you show it.");
});

test("it says so for two weeks", () => {
  assert.equal(showCopied(copy({}), new Date("2026-08-24T11:00:00Z")), true);
  assert.equal(showCopied(copy({}), new Date("2026-08-24T13:00:00Z")), false);
});
