import type { Rules } from "../guided/engine";

// A gas in a cylinder with a piston, and two of the class's demonstrations: a
// balloon on a bottle, and a can that gets crushed. Everything follows from
// PV = nRT, with the notes' units (atm, L, mol, K) and R = 0.0821.

export const R = 0.0821;
/** What one mole takes up at 1 atm and 300 K. */
export const ROOM = R * 300;

export type Cylinder = {
  scene: "cylinder";
  /** Moles. */
  n: number;
  /** Kelvin. */
  T: number;
  /** Liters. */
  V: number;
  /** Free: the piston moves until the gas matches the air outside, 1 atm. Locked: it can't move. */
  piston: "free" | "locked";
  /** Before the last thing that was done to it, to say what changed. */
  was?: { P: number; V: number; T: number };
};
/** `T`: the water the bottle stands in. */
export type Bottle = { scene: "bottle"; T: number };
export type Can = { scene: "can"; crushed: boolean };
export type Stage = Cylinder | Bottle | Can;

export const pressureOf = (s: Cylinder) => (s.n * R * s.T) / s.V;
export const free = (n = 1, T = 300): Cylinder => ({ scene: "cylinder", n, T, V: n * R * T, piston: "free" });
export const locked = (n = 1, T = 300, V = ROOM): Cylinder => ({ scene: "cylinder", n, T, V, piston: "locked" });
export const bottle = (T = 300): Bottle => ({ scene: "bottle", T });
export const can = (crushed = false): Can => ({ scene: "can", crushed });
export const ICE_WATER = 275;
export const HOT_WATER = 350;
/** The bottle's and balloon's gas together, in liters: the pressure stays 1 atm. */
export const bottleVolume = (T: number) => (0.55 * T) / 300;

/** The most and least the cylinder holds. */
export const V_MAX = ROOM * 2;
export const V_MIN = ROOM / 4;

export type ToolId = "heat" | "cool" | "squeeze" | "release" | "gas" | "vent" | "pin";
export type StageAction = { type: "use"; id: ToolId } | { type: "scene"; id: Stage["scene"] };
/** What a step waits for: the bench like this. `tool`: what gets it there. */
export type Need = { tool: ToolId; to: Stage };
export type Refusal = "not_that_one" | "hottest" | "coldest" | "smallest" | "biggest" | "most_gas" | "least_gas" | "too_big" | "not_for_this" | "crushed";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
export function same(a: Stage, b: Stage): boolean {
  if (a.scene === "cylinder" && b.scene === "cylinder") return a.piston === b.piston && close(a.n, b.n) && close(a.T, b.T) && close(a.V, b.V);
  if (a.scene === "bottle" && b.scene === "bottle") return a.T === b.T;
  return a.scene === "can" && b.scene === "can" && a.crushed === b.crushed;
}
/** The cylinder, once a free piston has settled. */
function settle(s: Cylinder): Cylinder | { refused: Refusal } {
  const next = s.piston === "free" ? { ...s, V: s.n * R * s.T } : s;
  return next.V > V_MAX * 1.001 ? { refused: "too_big" } : next;
}
export function changeWith(stage: Stage, id: ToolId): Stage | { refused: Refusal } {
  if (stage.scene === "bottle") {
    if (id === "heat") return stage.T >= HOT_WATER ? { refused: "hottest" } : bottle(HOT_WATER);
    if (id === "cool") return stage.T <= ICE_WATER ? { refused: "coldest" } : bottle(ICE_WATER);
    return { refused: "not_for_this" };
  }
  if (stage.scene === "can") {
    if (stage.crushed) return { refused: "crushed" };
    return id === "cool" ? can(true) : { refused: id === "heat" ? "hottest" : "not_for_this" };
  }
  const next = onCylinder(stage, id);
  return "refused" in next ? next : { ...next, was: { P: pressureOf(stage), V: stage.V, T: stage.T } };
}
function onCylinder(stage: Cylinder, id: ToolId): Cylinder | { refused: Refusal } {
  switch (id) {
    case "heat":
      return stage.T >= 600 ? { refused: "hottest" } : settle({ ...stage, T: stage.T * 2 });
    case "cool":
      return stage.T <= 150 ? { refused: "coldest" } : settle({ ...stage, T: stage.T / 2 });
    case "squeeze":
      return stage.V / 2 < V_MIN * 0.999 ? { refused: "smallest" } : { ...stage, V: stage.V / 2, piston: "locked" };
    case "release":
      return stage.V * 2 > V_MAX * 1.001 ? { refused: "biggest" } : { ...stage, V: stage.V * 2, piston: "locked" };
    case "gas":
      return stage.n >= 2 ? { refused: "most_gas" } : settle({ ...stage, n: 2 });
    case "vent":
      return stage.n <= 1 ? { refused: "least_gas" } : settle({ ...stage, n: 1 });
    case "pin":
      return settle({ ...stage, piston: stage.piston === "free" ? "locked" : "free" });
  }
}

/** Three digits, as a lab would write it. */
export function digits(x: number): string {
  if (x >= 100) return String(Math.round(x));
  return x.toFixed(x >= 10 ? 1 : 2);
}
const times = (now: number, was: number) => {
  const k = now / was;
  if (close(k, 1)) return "the same";
  return k > 1 ? `× ${Math.round(k * 100) / 100}` : `÷ ${Math.round((1 / k) * 100) / 100}`;
};

/** One row of the notebook: what was done, then P, V and T after it. */
export type Trial = { did: string; P: string; V: string; T: string };
const DID: Record<ToolId, (s: Stage) => string> = {
  heat: (s) => (s.scene === "cylinder" ? `Heated, piston ${s.piston}` : "Bottle in hot water"),
  cool: (s) => (s.scene === "cylinder" ? `Cooled, piston ${s.piston}` : s.scene === "bottle" ? "Bottle in ice water" : "Hot can in ice water"),
  squeeze: () => "Squeezed to half",
  release: () => "Pulled out to double",
  gas: (s) => `Added 1 mol, piston ${s.scene === "cylinder" ? s.piston : ""}`,
  vent: () => "Let 1 mol out",
  pin: (s) => (s.scene === "cylinder" && s.piston === "free" ? "Locked the piston" : "Freed the piston"),
};
export const valuesOf = (s: Stage): { P: string; V: string; T: string } =>
  s.scene === "cylinder" ? { P: `${digits(pressureOf(s))} atm`, V: `${digits(s.V)} L`, T: `${s.T} K` } : s.scene === "bottle" ? { P: "1.00 atm", V: `${bottleVolume(s.T).toFixed(2)} L`, T: `${s.T} K` } : s.crushed ? { P: "under 1 atm", V: "crushed", T: `${ICE_WATER} K` } : { P: "1.00 atm", V: "0.35 L", T: "373 K" };
/** What the last thing done changed, and by how much. */
export function changeOf(s: Stage): { P: string; V: string; T: string } | null {
  if (s.scene !== "cylinder" || !s.was) return null;
  return { P: times(pressureOf(s), s.was.P), V: times(s.V, s.was.V), T: times(s.T, s.was.T) };
}
const SEP = " | ";
const write = (t: Trial) => [t.did, t.P, t.V, t.T].join(SEP);
export const readTrial = (tried: string): Trial => {
  const [did, P, V, T] = tried.split(SEP);
  return { did, P, V, T };
};

export const gasRules: Rules<Stage, StageAction, Refusal, Need> = {
  start: free(),
  act(stage, a, need) {
    if (a.type === "scene") return need ? { refused: "not_that_one" } : { stage: a.id === "cylinder" ? free() : a.id === "bottle" ? bottle() : can() };
    if (need && need.tool !== a.id) return { refused: "not_that_one" };
    const next = changeWith(stage, a.id);
    if ("refused" in next) return next;
    return { stage: next, tried: write({ did: DID[a.id](stage), ...valuesOf(next) }) };
  },
  reached: (need, stage) => same(need.to, stage),
  refusalText(no) {
    switch (no) {
      case "not_that_one":
        return "That isn't part of this one. The task at the top left says what to use.";
      case "hottest":
        return "That's as hot as it goes here.";
      case "coldest":
        return "That's as cold as it goes here.";
      case "smallest":
        return "The piston won't go in any farther.";
      case "biggest":
        return "The piston is all the way out.";
      case "most_gas":
        return "2 moles is all the gas this cylinder takes.";
      case "least_gas":
        return "Leave 1 mole in, so there's something to test.";
      case "too_big":
        return "The gas would need more room than the cylinder has. Cool it, let some gas out, or lock the piston first.";
      case "not_for_this":
        return "That goes with the cylinder. Heat or cool this one.";
      case "crushed":
        return "That can is done! Choose the can again for a new one.";
    }
  },
};
