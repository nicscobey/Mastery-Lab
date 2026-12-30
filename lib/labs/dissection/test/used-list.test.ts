import test from "node:test";
import assert from "node:assert/strict";
import { usedListsSay } from "../used-list";

test("after adding a bone lab: which list it uses, and whether it changed meanwhile", () => {
  assert.equal(usedListsSay([]), "");
  assert.equal(usedListsSay([{ className: "Anatomy", list: "Extended" }]), " It uses the class’s bone list: Extended.");
  assert.equal(usedListsSay([{ className: "Anatomy", list: "Extended", shown: "Extended" }]), " It uses the class’s bone list: Extended.");
  assert.equal(usedListsSay([{ className: "Anatomy", list: "Extended, with 1 change", shown: "Essentials" }]), " The class’s bone list was changed while you were adding it, so it uses Extended, with 1 change, not Essentials.");
  assert.equal(
    usedListsSay([{ className: "Period 1", list: "Standard", shown: "Standard" }, { className: "Period 2", list: "Extended", shown: "Essentials" }]),
    " It uses each class’s bone list. Period 1: Standard; Period 2: Extended (changed while you were adding it, not Essentials).",
  );
});
