import assert from "node:assert/strict";
import test from "node:test";
import { readPercent, studentsWho, type ItemStudent } from "../message-who";

const s = (name: string, over: Partial<ItemStudent>): ItemStudent => ({ name, email: null, missing: false, notStarted: false, score: null, ...over });
const all = [s("ana", { score: 69.5 }), s("ben", { score: 70 }), s("cy", { missing: true }), s("dee", { notStarted: true }), s("eli", { score: 0 })];
const names = (...args: [Parameters<typeof studentsWho>[1], number | null]) => studentsWho(all, ...args).map((x) => x.name);

test("message students who: missing, not started, below or above a percent", () => {
  assert.deepEqual(names("missing", null), ["cy"]);
  assert.deepEqual(names("not_started", null), ["dee"]);
  assert.deepEqual(names("below", 70), ["ana", "eli"], "missing work has no score, so it isn't below");
  assert.deepEqual(names("above", 69), ["ana", "ben"]);
  assert.deepEqual(names("below", null), [], "nobody until there's a number");
});

test("a typed percent", () => {
  assert.deepEqual(["70", " 69.5 ", "", " ", "abc", "-1", "0"].map(readPercent), [70, 69.5, null, null, null, null, 0]);
});
