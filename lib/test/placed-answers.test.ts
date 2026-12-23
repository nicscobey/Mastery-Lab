import assert from "node:assert/strict";
import test from "node:test";
import { checkPlaced, leftToPlace, marksLine, placedAsk, placedKeyText, readPlacedGiven, readPlacedSpec, type ClickSpec, type MatchAsk, type OrderAsk, type PlacedSpec, type PlacedType } from "../placed-answers";

const PICTURE = "11111111-2222-4333-8444-555555555555";
const MATCH = { items: ["Sodium", "Potassium", "Iron"], answers: ["Na", "K", "Fe"], extra: ["Po"] };
const ORDER = { items: ["Mass", "Volume", "Divide"], top: "First", bottom: null };
const SORT = { groups: [{ name: "Physical", items: ["Melting", "Tearing"] }, { name: "Chemical", items: ["Rusting"] }], extra: ["Water"] };
const CLICK: ClickSpec = {
  picture: PICTURE,
  every: false,
  areas: [{ shape: "box", x: 10, y: 10, w: 20, h: 20, label: "A" }, { shape: "oval", x: 50, y: 50, w: 20, h: 10, label: null }, { shape: "outline", points: [[80, 80], [100, 80], [100, 100]], label: null }],
};
const read = (type: PlacedType, v: unknown) => readPlacedSpec(type, JSON.stringify(v));

test("the editor's settings: tidied, empty rows dropped, or what to fix", () => {
  assert.deepEqual(read("match", { ...MATCH, items: [" Sodium ", "Potassium", "Iron", ""], answers: ["Na", "K", "Fe", ""], extra: ["Po", "", "Po"] }), MATCH);
  assert.equal(read("match", { items: ["Sodium", "Iron"], answers: ["Na", ""] }), "Add the match for “Iron”.");
  assert.equal(read("match", { items: ["a", "a"], answers: ["1", "2"] }), "“a” is there twice.");
  assert.match(read("match", { items: ["a", "b"], answers: ["1", "2"], extra: ["2"] }) as string, /is a right answer/);
  assert.deepEqual(read("order", { ...ORDER, bottom: " " }), ORDER);
  assert.equal(read("order", { items: ["a", ""] }), "Add at least 2 steps.");
  assert.deepEqual(read("sort", SORT), SORT);
  assert.equal(read("sort", { groups: [{ name: "", items: ["x"] }, { name: "B", items: ["y"] }] }), "Give every group a name.");
  assert.match(read("sort", { groups: [{ name: "A", items: ["x"] }, { name: "B", items: ["x", "y"] }] }) as string, /only one group/);
  assert.deepEqual(read("click", CLICK), CLICK);
  assert.equal(read("click", { areas: CLICK.areas }), "Add the picture students click.");
  assert.equal(read("click", { picture: PICTURE, areas: [] }), "Mark at least one right area on the picture.");
  assert.equal((read("click", { ...CLICK, areas: CLICK.areas.slice(0, 1), every: true }) as ClickSpec).every, false, "one area can't need every area");
});

test("a preview is mixed up, never already right, and doesn't change between looks", () => {
  const all = new Set<string>();
  for (let i = 0; i < 40; i += 1) {
    const ask = placedAsk("order", ORDER, `s${i}`) as OrderAsk;
    assert.notDeepEqual(ask.items, ORDER.items);
    assert.deepEqual([...ask.items].sort(), [...ORDER.items].sort());
    all.add(ask.items.join());
  }
  assert.ok(all.size > 3);
  assert.deepEqual(placedAsk("match", MATCH, "x"), placedAsk("match", MATCH, "x"));
  assert.equal((placedAsk("match", { items: ["a", "b"], answers: ["1", "1"], extra: ["2"] }, "x") as MatchAsk).again, true);
});

test("marks, the same as the database's", () => {
  const check = (type: PlacedType, spec: PlacedSpec, given: unknown) => {
    const m = checkPlaced(type, spec, readPlacedGiven(type, given));
    return [m.correct, m.right, m.total, Math.round(m.part * 100) / 100];
  };
  assert.deepEqual(check("match", MATCH, { put: ["Na", "K", "Fe"] }), [true, 3, 3, 1]);
  assert.deepEqual(check("match", MATCH, { put: ["Na", "Fe", null] }), [false, 1, 3, 0.33]);
  assert.deepEqual(check("match", MATCH, { put: [null, null, null] }), [false, 0, 3, 0]);
  assert.deepEqual(check("order", ORDER, { order: ["Volume", "Mass", "Divide"] }), [false, 1, 3, 0.33]);
  assert.deepEqual(check("sort", SORT, { in: { Melting: 0, Tearing: 0, Rusting: 1 } }), [true, 3, 3, 1]);
  assert.deepEqual(check("sort", SORT, { in: { Melting: 0, Tearing: 0, Rusting: 1, Water: 0 } }), [false, 2, 3, 0.67]);
  for (const [pin, ok] of [[[30, 30], true], [[31, 30], false], [[60, 55], true], [[51, 51], false], [[95, 85], true], [[82, 95], false]] as const) {
    assert.equal(check("click", CLICK, { pins: [pin] })[0], ok, String(pin));
  }
  const every = { ...CLICK, every: true };
  assert.deepEqual(check("click", every, { pins: [[15, 15], [60, 55], [95, 85]] }), [true, 3, 3, 1]);
  assert.deepEqual(check("click", every, { pins: [[15, 15], [16, 16], [95, 85]] }), [false, 2, 3, 0]);
});

test("what's left to place", () => {
  const match = placedAsk("match", MATCH, "x");
  assert.equal(leftToPlace("match", match, null), 3);
  assert.equal(leftToPlace("match", match, { put: ["Na", null, "Fe"] }), 1);
  assert.equal(leftToPlace("order", placedAsk("order", ORDER, "x"), null), 1);
  assert.equal(leftToPlace("sort", placedAsk("sort", SORT, "x"), { in: { Melting: 0 } }), 0, "some may fit no group");
  assert.equal(leftToPlace("sort", placedAsk("sort", { ...SORT, extra: [] }, "x"), { in: { Melting: 0 } }), 2);
  assert.equal(leftToPlace("click", { picture: PICTURE, pins: 3 }, { pins: [[1, 1]] }), 2);
});

test("only the shape of an answer gets through, and the words for the key", () => {
  assert.equal(readPlacedGiven("sort", { in: { a: 9 } }), null);
  assert.equal(readPlacedGiven("click", { pins: [[1, 101]] }), null);
  assert.equal(readPlacedGiven("match", { put: [1] }), null);
  assert.equal(marksLine("order", { right: 1, total: 3 }), "1 of 3 is in the right place.");
  assert.equal(placedKeyText("sort", SORT), "Physical: Melting, Tearing; Chemical: Rusting");
});
