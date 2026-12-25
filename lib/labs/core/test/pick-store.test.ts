import assert from "node:assert/strict";
import { test } from "node:test";
import { createPickStore } from "@/app/ui/labs/shell/pick-store";

// Pick up, then place (docs/labs/unified-lab-ux.md): the first click picks a
// thing up and only its places can be clicked (and glow); the second click
// puts it there; clicking the thing again puts it back.

test("pick up, then place: only the places are clickable, then everything is again", () => {
  const picks = createPickStore();
  const done: string[] = [];
  picks.setItems({
    beaker: { label: "Pick up the beaker", activate: () => picks.pickUp("beaker", "the beaker", { balance: { label: "Put the beaker on the balance", activate: () => done.push("on balance") } }) },
    goggles: { label: "Put on the safety goggles", activate: () => done.push("goggles") },
  });
  assert.equal(picks.item("balance"), undefined, "the balance isn't a thing to click on its own");

  picks.activate("beaker");
  assert.equal(picks.getState().held, "beaker");
  assert.ok(picks.isPlace("balance"));
  assert.equal(picks.item("goggles"), undefined, "nothing else while carrying");
  assert.equal(picks.item("balance")?.label, "Put the beaker on the balance");
  assert.equal(picks.item("beaker")?.label, "Put the beaker back");

  picks.activate("balance");
  assert.deepEqual(done, ["on balance"]);
  assert.equal(picks.getState().held, null);
  assert.ok(!picks.isPlace("balance"));
  assert.equal(picks.item("goggles")?.label, "Put on the safety goggles", "everything's back");
});

test("clicking the carried thing again puts it back, and nothing happens", () => {
  const picks = createPickStore();
  const done: string[] = [];
  picks.setItems({ beaker: { label: "Pick up the beaker", activate: () => picks.pickUp("beaker", "the beaker", { balance: { label: "On the balance", activate: () => done.push("placed") } }) } });
  picks.activate("beaker");
  picks.activate("beaker");
  assert.equal(picks.getState().held, null);
  assert.deepEqual(done, []);
});

test("Tab moves only through the carried thing and its places, while carrying", () => {
  const picks = createPickStore();
  const o = {} as never;
  for (const id of ["beaker", "balance", "goggles"]) {
    picks.register(id, o);
    picks.onScreen.add(id);
  }
  picks.setItems({ beaker: { label: "Pick up", activate: () => picks.pickUp("beaker", "the beaker", { balance: { label: "On the balance", activate: () => {} } }) }, goggles: { label: "Goggles", activate: () => {} } });
  assert.deepEqual(picks.tabbable(), ["beaker", "goggles"]);
  picks.focus("goggles");
  picks.activate("beaker");
  assert.deepEqual(picks.tabbable(), ["beaker", "balance"]);
  assert.equal(picks.getState().focused, null, "the focus leaves what can't be clicked now");
});

test("a thing with its own name goes back by that name, with no \"the\"", () => {
  const picks = createPickStore();
  picks.pickUp("sample-3", "sample 3", {});
  assert.equal(picks.item("sample-3")?.label, "Put sample 3 back");
});
