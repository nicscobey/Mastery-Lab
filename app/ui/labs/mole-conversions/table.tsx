"use client";

import { useMemo } from "react";
import { balanceText, type Bench } from "@/lib/labs/mole-conversions/model";
import { SUBSTANCES, formulaOf, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { Balance } from "../equipment/balance/model";
import { SafetyGoggles } from "../equipment/goggles/model";
import type { Target } from "../guided/kit";
import { READOUTS_AT, TANK_AT, TANK_REACH } from "../guided/things";
import { Carried } from "../shell/hologram/carried";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/places";
import { HologramPad } from "../shell/hologram/pad";
import { Readouts } from "../shell/hologram/readouts";
import { HologramTable } from "../shell/hologram/table";
import { HologramSpace, useWorkspace } from "../shell/hologram/workspace";
import type { Quality } from "../shell/stage/quality";
import { ParticleCounter, readoutsOf, type CounterShows } from "./counter";
import { BALANCE_AT, BALANCE_SIZE, BOAT_REACH, GOGGLES_AT, JAR, JAR_SPOTS, ON_PAD, PAN, jarId } from "./places";
import { Boat, Jar, LoadedScoop, Pile, Scoop } from "./samples";

// Mole conversions at the hologram table (docs/labs/hologram-table.md): the
// real balance and jars stand along its near edge, and what's weighed shows
// in the light as particles, a box to the mole. Drag from a jar to the boat.

/** Where Salty points, and what the marker stands over. */
export function targetsFor(jars: readonly SubstanceId[]): Record<string, Target> {
  return {
    goggles: { at: GOGGLES_AT },
    balance: { at: PAN },
    counter: { at: TANK_AT },
    ...Object.fromEntries(jars.map((id, i) => [jarId(id), { at: JAR_SPOTS[i], top: JAR.h + 0.036 }])),
  };
}

export function MoleScene({ bench, jars, counter, quality, on, tareNext, onAdd }: { bench: Bench; jars: readonly SubstanceId[]; counter: CounterShows; quality: Quality; /** The lab has started. */ on: boolean; /** Tare is the next thing to press. */ tareNext: boolean; /** One scoop, of the size last used. Did it go in? */ onAdd: (of: SubstanceId) => boolean }) {
  const work = useWorkspace({ at: PAN, reach: BOAT_REACH, locked: true, change: (what, by) => by > 0 && what.startsWith("jar-") && onAdd(what.slice(4) as SubstanceId) });
  const text = balanceText(bench);
  const reading = useMemo(() => () => ({ text, steady: true }), [text]);
  const { boat } = bench;
  return (
    <HologramTable on={on} pickId="viewer" live={hands.live}>
      <ParticleCounter shows={counter} />
      <HologramSpace at={TANK_AT} reach={TANK_REACH} work={work} />
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts at={READOUTS_AT} shown={readoutsOf(counter, text)} />
        <group position={BALANCE_AT} scale={BALANCE_SIZE}>
          <Balance x={0} z={0} reading={reading} boat={<Boat>{boat && <Pile of={SUBSTANCES[boat.of]} grams={boat.grams} />}</Boat>} tareNext={tareNext} />
        </group>
        <Scoop bench={bench} jars={jars} />
      </group>
      {jars.map((id, i) => (
        <group key={`${id} ${i}`}>
          <HologramPad name={formulaOf(SUBSTANCES[id])} pickId={jarId(id)} what={jarId(id)} at={JAR_SPOTS[i]} color="#59c8ff" onHold={work.pad}>
            <Jar of={SUBSTANCES[id]} quality={quality} />
          </HologramPad>
          <Carried what={jarId(id)} pad={JAR_SPOTS[i]}>
            <LoadedScoop color={SUBSTANCES[id].color} />
          </Carried>
        </group>
      ))}
      {!bench.goggles && (
        <HologramPad name="goggles" pickId="goggles" what="goggles" at={GOGGLES_AT} color="#ffc24a" onHold={() => {}}>
          <Goggles />
        </HologramPad>
      )}
    </HologramTable>
  );
}

function Goggles() {
  return (
    <group scale={0.6} position={[0, ON_PAD, 0]}>
      <SafetyGoggles x={0} z={0} yaw={Math.PI - 0.3} />
    </group>
  );
}
