import { seededRandom } from "@/lib/labs/core/sim/random";
import { METALS, SAMPLE_VOLUME, SAMPLES, START_WATER, VOLUME_NOISE, type MetalId } from "./constants";

// Everything random in an attempt comes from its seed (lab framework §7),
// so a run can be replayed exactly.

export type Sample = {
  /** As the balance weighs it, to 0.01 g: nominal volume × the metal's density. */
  massG: number;
  /** The water it pushes up, mL (its nominal volume with the ±0.5 % of a real sample). */
  volumeML: number;
};

/** What the bench needs: the samples and the starting water. The metal isn't here: a saved attempt's page never gets it (the server keeps it until hand-in). */
export type BenchSetup = { samples: Sample[]; startWaterML: number };
/** A whole draw: the bench, and the metal. */
export type Randomized = BenchSetup & { metal: MetalId };

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

export function randomize(seed: number): Randomized {
  const rand = seededRandom(seed);
  const metal = METALS[Math.floor(rand() * METALS.length)];
  const samples = Array.from({ length: SAMPLES }, () => {
    const nominal = SAMPLE_VOLUME.min + rand() * (SAMPLE_VOLUME.max - SAMPLE_VOLUME.min);
    const noise = (rand() * 2 - 1) * VOLUME_NOISE;
    return { massG: round(nominal * metal.density, 2), volumeML: round(nominal * (1 + noise), 3) };
  });
  const startWaterML = round(START_WATER.min + rand() * (START_WATER.max - START_WATER.min), 1);
  return { metal: metal.id, samples, startWaterML };
}
