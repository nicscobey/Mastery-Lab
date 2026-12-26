import { dipolesOf, moleculeOf, type Arrow, type Domains, type El, type MoleculeId } from "./chem";

// What the molecule viewer can hold: the four things the lab looks at.

/** What's in the viewer. */
export type Stage =
  /** A center atom, to join atoms and lone pairs to. */
  | { kind: "shape"; domains: Domains }
  /** Two atoms sharing (or not sharing) a pair of electrons. */
  | { kind: "bond"; left: El; right: El }
  /** One molecule, with its bond dipoles as the student has drawn them, and the electric field. */
  | { kind: "molecule"; id: MoleculeId; arrows: Arrow[]; field: boolean }
  /** Two of the same molecule: how far the second has been turned (quarters), and whether they've been warmed until they came apart. */
  | { kind: "pair"; id: MoleculeId; turn: number; heated: boolean };

export const onStage = {
  shape: (atoms = 0, pairs = 0): Stage => ({ kind: "shape", domains: { atoms, pairs } }),
  bond: (left: El, right: El): Stage => ({ kind: "bond", left, right }),
  molecule: (id: MoleculeId, drawn = false): Stage => ({ kind: "molecule", id, arrows: drawn ? dipolesOf(moleculeOf(id)) : moleculeOf(id).bonds.map(() => 0 as Arrow), field: false }),
  /** Turn 2: unlike ends facing (see `facingOf`). */
  pair: (id: MoleculeId, turn = 0): Stage => ({ kind: "pair", id, turn, heated: false }),
};
