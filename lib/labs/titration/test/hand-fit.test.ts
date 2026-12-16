import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EQUIPMENT } from "@/app/ui/labs/equipment/index";
import { glassesGeometry } from "@/app/ui/labs/equipment/goggles/geometry";
import { indicatorBottleAt } from "@/app/ui/labs/titration/bench-layout";
import { ACTION_GRIPS, actionKeys, smooth, type HandActionKind, type Key } from "@/app/ui/labs/titration/hand-actions";
import { benchDistance, handMesh, posedVertices, type HandMesh } from "@/app/ui/labs/shell/hands/fit";
import { gripKey, handInTool, type FittedGrip } from "@/app/ui/labs/shell/hands/grips";

// The measured hand fit (docs/labs/lab-framework.md §9), for every tool and
// every grip it declares: the real glove (public/labs/hands/),
// posed as the lab poses it, placed as the grip places it, measured against
// the tool's own shape. How deep any part of the glove goes into the tool,
// and that the hand touches it at all.
//
// Every grip is fitted: no part of the glove more than half a millimeter
// into its tool, and the hand within half a millimeter of it (fitted
// 2026-12-13; docs/review/hand-fit.md). The dropper's pinch has its own detailed checks
// in dropper-grip.test.ts; e2e/30-lab-grips.spec.ts photographs them all.

const hands: Partial<Record<"left" | "right", HandMesh>> = {};
before(async () => {
  for (const side of ["left", "right"] as const) {
    const buf = readFileSync(new URL(`../../../../public/labs/hands/${side}.glb`, import.meta.url));
    const gltf = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) =>
      new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", resolve, reject),
    );
    hands[side] = handMesh(gltf.scene);
  }
});

const mm = (m: number) => m * 1000;

/** The glove in the tool's space, posed at `curl`. */
function gloveOnTool(g: FittedGrip, curl: number) {
  const h = hands[g.side]!;
  const { q, wrist } = handInTool(g);
  return { h, verts: posedVertices(h, g.pose, curl).map((v) => v.applyQuaternion(q).add(wrist)) };
}

/** The goggles' frame as triangles (their geometry: brow, hinges, arms), for the distance to a thin frame. */
function gogglesFrame(): THREE.Triangle[] {
  const g = glassesGeometry();
  const out: THREE.Triangle[] = [];
  for (const geo of [g.brow, ...g.hinges, ...g.temples.flatMap((t) => [t.arm, t.ratchet, t.tip])]) {
    const pos = geo.getAttribute("position");
    const idx = geo.getIndex();
    const at = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2];
      out.push(new THREE.Triangle(at(a), at(b), at(c)));
    }
  }
  return out;
}

/** Deepest point of the glove inside the tool (mm; negative = inside), and the closest any part comes (mm). */
function measure(g: FittedGrip, solid: ((p: THREE.Vector3) => number) | null) {
  const { h, verts } = gloveOnTool(g, g.holdCurl);
  if (solid) {
    let deepest = Infinity;
    let where = "";
    verts.forEach((v, i) => {
      const d = solid(v);
      if (d < deepest) {
        deepest = d;
        where = h.finger[i];
      }
    });
    return { deepest: mm(deepest), closest: mm(Math.max(deepest, 0)), where };
  }
  const frame = gogglesFrame();
  const p = new THREE.Vector3();
  let closest = Infinity;
  let where = "";
  verts.forEach((v, i) => {
    for (const t of frame) {
      const d = t.closestPointToPoint(v, p).distanceTo(v);
      if (d < closest) {
        closest = d;
        where = h.finger[i];
      }
    }
  });
  return { deepest: null, closest: mm(closest), where };
}

/**
 * The limits: how deep the glove may go into each tool (mm), and how close
 * it must come (mm: it holds it). Every grip is fitted: half a millimeter.
 */
const LIMITS: Record<string, { inside: number | null; touch: number }> = {
  "dropper.pinch": { inside: 0.5, touch: 0.5 },
  "flask.power": { inside: 0.5, touch: 0.5 },
  "burette.pinch": { inside: 0.5, touch: 0.5 },
  "goggles.pinch": { inside: null, touch: 0.5 },
  "reagent-bottle.power": { inside: 0.5, touch: 0.5 },
  "pipette.power": { inside: 0.5, touch: 0.5 },
  // Density's (fitted 2026-12-15, density-shell).
  "beaker.power": { inside: 0.5, touch: 0.5 },
  "wash-bottle.power": { inside: 0.5, touch: 0.5 },
  "graduated-cylinder.power": { inside: 0.5, touch: 0.5 },
  "metal-sample.power": { inside: 0.5, touch: 0.5 },
};

test("hand fit: every tool's grips are listed, and every grip has its limits", () => {
  const keys = EQUIPMENT.flatMap((e) => e.grips.map(gripKey));
  assert.deepEqual([...keys].sort(), Object.keys(LIMITS).sort());
  for (const e of EQUIPMENT) for (const g of e.grips) assert.equal(g.tool, e.id, `${gripKey(g)} belongs to ${e.id}`);
});

for (const e of EQUIPMENT) {
  for (const g of e.grips) {
    test(`hand fit: ${gripKey(g)}`, () => {
      const limit = LIMITS[gripKey(g)];
      const m = measure(g, e.solid);
      const said = `${gripKey(g)}: deepest ${m.deepest?.toFixed(2) ?? "–"} mm (${m.where}), closest ${m.closest.toFixed(2)} mm`;
      if (limit.inside !== null) assert.ok(m.deepest! >= -limit.inside, `${said}: more than ${limit.inside} mm into the ${e.name.toLowerCase()}`);
      assert.ok(m.closest <= limit.touch, `${said}: doesn't touch the ${e.name.toLowerCase()}`);
    });
  }
}

// ---------------------------------------------------------------- every moment of each action

/**
 * The deepest the glove goes into the bench or its glassware (the bench
 * top, the burette and stopcock, the flask under it, the indicator bottles)
 * over a whole action, every 50 ms of the time the hand is out at the bench
 * (moments in front of the face, putting goggles on, are left out).
 */
function deepestOverAction(kind: HandActionKind): { mm: number; at: number; where: string } {
  const grip = ACTION_GRIPS[kind];
  const h = hands.right!;
  const keys = actionKeys({ kind, indicator: "phenolphthalein", startedAt: 0 }, indicatorBottleAt("phenolphthalein"));
  const held = keys.filter((k): k is Key & { pose: Exclude<Key["pose"], "idle"> } => k.pose !== "idle");
  const { q: handQ, wrist } = handInTool(grip);
  const bottles = (["phenolphthalein", "bromothymol_blue", "methyl_orange"] as const).map((b) => indicatorBottleAt(b));
  let worst = { mm: Infinity, at: 0, where: "" };
  for (let t = held[0].t; t <= held[held.length - 1].t + 1e-9; t += 0.05) {
    let i = 0;
    while (i < held.length - 2 && t >= held[i + 1].t) i += 1;
    const a = held[i];
    const b = held[i + 1];
    if (a.pose.space !== "world" || b.pose.space !== "world") continue;
    const k = smooth(Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))));
    // The tool's pose; the glove sits on it as its grip places it.
    const p = a.pose.p.clone().lerp(b.pose.p, k);
    const q = a.pose.q.clone().slerp(b.pose.q, k);
    const curl = a.curl + (b.curl - a.curl) * k;
    posedVertices(h, grip.pose, curl).forEach((v, n) => {
      const world = v.applyQuaternion(handQ).add(wrist).applyQuaternion(q).add(p);
      const d = mm(benchDistance(world, bottles));
      if (d < worst.mm) worst = { mm: d, at: t, where: h.finger[n] };
    });
  }
  return worst;
}

/**
 * How deep each action's glove may go into the bench or its glassware (mm):
 * half a millimeter for every action. Fitted 2026-12-13 (hand-fit branch):
 * the goggles' own pose keeps the fingers above the bench as the hand takes
 * them, and the NaOH bottle goes over in front of the burette.
 */
const MOMENT_LIMITS: Record<HandActionKind, number> = { goggles: 0.5, indicator: 0.5, naoh: 0.5, hcl: 0.5 };

for (const kind of Object.keys(MOMENT_LIMITS) as HandActionKind[]) {
  test(`hand fit, every moment: ${kind} (${gripKey(ACTION_GRIPS[kind])})`, () => {
    const w = deepestOverAction(kind);
    assert.ok(w.mm >= -MOMENT_LIMITS[kind], `${kind} at ${w.at.toFixed(2)} s: ${w.where} ${(-w.mm).toFixed(1)} mm into the bench or its glassware`);
  });
}
