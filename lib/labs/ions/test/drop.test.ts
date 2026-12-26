import assert from "node:assert/strict";
import { test } from "node:test";
import { FREE_BOTTLES, SOLUTIONS, mix, solutionOf, type SolutionId } from "../chem";
import { onStage } from "../stage";
import { TANK } from "../../guided/tank";
import { amounts, ionRadius, ionsFor, lattice, settled, type DrawnIon } from "../drop";

const count = (ions: readonly DrawnIon[], id: string) => ions.filter((i) => i.id === id).length;

test("whole formula units are drawn, so the ions are in the formula's ratio", () => {
  for (const id of Object.keys(SOLUTIONS) as SolutionId[]) {
    const c = solutionOf(id);
    const ions = ionsFor(onStage.crystal(id), null, []);
    assert.equal(count(ions, c.cation) * c.anions, count(ions, c.anion) * c.cations, id);
    assert.ok(ions.every((i) => i.place), "a crystal is all in place");
    assert.ok(ions.length >= 4 && ions.length <= 13, `${id}: ${ions.length}`);
    assert.ok(ionsFor(onStage.crystal(id, true), null, ions).every((i) => !i.place), "and comes apart in water");
  }
});

test("when a solid forms every one of its ions is used up, and only the spectators are left", () => {
  for (const a of FREE_BOTTLES)
    for (const b of FREE_BOTTLES) {
      if (a === b) continue;
      const m = mix(a, b);
      const ions = ionsFor(onStage.well(a, b), null, ionsFor(onStage.well(a), b, []));
      assert.ok(ions.length <= 17, `${a} ${b}: ${ions.length}`);
      for (const i of ions) assert.equal(!!i.place, !!m.solid && !i.spectator, `${a} ${b} ${i.id}`);
      if (m.solid) assert.equal(count(ions, m.solid.cation) * m.solid.anions, count(ions, m.solid.anion) * m.solid.cations, `${a} ${b}`);
    }
});

test("adding the second solution leaves the first one's ions where they are", () => {
  const first = ionsFor(onStage.well("NaCl"), "AgNO3", []);
  const both = ionsFor(onStage.well("NaCl", "AgNO3"), null, first);
  for (const i of first) assert.deepEqual([both.find((o) => o.key === i.key)?.x, both.find((o) => o.key === i.key)?.id], [i.x, i.id]);
  assert.equal(new Set(both.map((i) => i.key)).size, both.length);
  assert.deepEqual(amounts(onStage.well("NaOH"), "MgSO4").a, [{ id: "Na", n: 4 }, { id: "OH", n: 4 }]);
});

test("ions stay in the tank and don't pile up on each other", () => {
  for (const [a, b] of [["NaCl", "AgNO3"], ["FeCl3", "NaOH"], ["MgCl2", "K3PO4"], ["KNO3", "CaCl2"], ["Na3PO4", "CaNO32"]] as [SolutionId, SolutionId][]) {
    const ions = settled(ionsFor(onStage.well(a, b), null, []));
    ions.forEach((i, n) => {
      assert.ok(Math.hypot(i.x, i.z) < TANK.r && i.y > TANK.bottom && i.y < TANK.top, `${a} ${b} ${i.id}`);
      if (i.place) assert.ok(Math.hypot(i.x - i.place.x, i.y - i.place.y, i.z - i.place.z) < 0.002);
      for (const o of ions.slice(n + 1)) assert.ok(Math.hypot(i.x - o.x, i.y - o.y, i.z - o.z) > (ionRadius(i.id) + ionRadius(o.id)) * 0.7, `${a} ${b}: ${i.id} on ${o.id}`);
    });
  }
});

test("in a lattice, opposite charges are neighbors", () => {
  assert.deepEqual(lattice({ id: "Ag", n: 4 }, { id: "Cl", n: 4 }, 4, 1, 0).map((p) => p.id), ["Cl", "Ag", "Cl", "Ag", "Ag", "Cl", "Ag", "Cl"]);
});
