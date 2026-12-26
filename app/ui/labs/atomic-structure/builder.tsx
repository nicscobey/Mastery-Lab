"use client";

import { ELEMENTS, NAMES, PARTICLES, chargeOf, massNumber, signed, type Particle } from "@/lib/labs/atomic-structure/atoms";
import type { Bench } from "@/lib/labs/atomic-structure/model";
import { hands } from "../shell/hologram/hands";
import { HologramPad } from "../shell/hologram/pad";
import { Readouts } from "../shell/hologram/readouts";
import { PROJECTOR } from "../shell/hologram/places";
import { HologramTable } from "../shell/hologram/table";
import { HologramSpace, useWorkspace } from "../shell/hologram/workspace";
import { AtomModel, COLORS, shapeOf, useParticles } from "./atom-model";
import { ATOM_AT, CATCH_R, ELECTRON_R, NUCLEON_R, PADS, PAD_IDS, READOUTS_AT } from "./places";

// The atom on the hologram table (shell/hologram/): the table, the pads and
// the holding are every lab's; the atom and what its displays say are this
// one's.

export type Off = readonly ("mass" | "name" | "charge")[];
/** One particle in or out; says whether it happened. */
export type Change = (what: Particle, by: 1 | -1) => boolean;

export function AtomBuilder({ bench, cloud, gold, off, on, locked, change }: { bench: Bench; cloud: boolean; gold: boolean; off: Off; on: boolean; /** The atom can be turned, but nothing taken out. */ locked: boolean; change: Change }) {
  const kit = useParticles();
  const work = useWorkspace({ at: ATOM_AT, reach: CATCH_R, locked, change: (what, by) => change(what as Particle, by) });
  const d = displaysOf(bench, off);
  return (
    <HologramTable on={on} pickId="builder" live={hands.live}>
      <AtomModel counts={bench.counts} kit={kit} cloud={cloud} gold={gold} />
      <HologramSpace at={ATOM_AT} reach={CATCH_R} work={work} />
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts
          at={READOUTS_AT}
          shown={[
            { title: "Mass", w: 0.17, value: d.mass && `${d.mass.value} amu`, change: d.mass?.change },
            { title: "Element", w: 0.25, value: d.name && d.name.value, change: d.name?.change },
            { title: "Charge", w: 0.13, value: d.charge && d.charge.value, change: d.charge?.change },
          ]}
        />
      </group>
      {PARTICLES.map((what) => (
        <HologramPad key={what} name={NAMES[what].many} pickId={PAD_IDS[what]} what={what} at={PADS[what]} color={COLORS[what]} piece={{ shape: shapeOf(kit, what), r: what === "e" ? ELECTRON_R : NUCLEON_R, material: kit[what] }} onHold={work.pad} />
      ))}
    </HologramTable>
  );
}

// ---------------------------------------------------------------- the displays

/** What each display says, and what the last particle changed on it. */
export function displaysOf(bench: Bench, off: Off) {
  const { counts, last } = bench;
  const { p } = counts;
  const moved = (yes: boolean, text: string) => (last && yes ? text : null);
  const by = last?.by ?? 0;
  const wasNamed = last?.what === "p";
  return {
    mass: off.includes("mass") ? null : { value: `${counts.p + counts.n + counts.e ? "≈ " : ""}${massNumber(counts)}`, change: moved(last?.what !== "e", signed(by)) },
    name: off.includes("name") ? null : { value: p ? ELEMENTS[p].name : "No element yet", change: moved(wasNamed, "new element") },
    charge: off.includes("charge") ? null : { value: signed(chargeOf(counts)), change: moved(last?.what !== "n", signed(last?.what === "e" ? -by : by)) },
  };
}
