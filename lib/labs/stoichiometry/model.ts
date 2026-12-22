import type { LabModel, ModelEvent, Refused } from "@/lib/labs/core/model";
import { settling } from "@/lib/labs/core/sim/instrument";
import { putOnGoggles, waitUntilSteady } from "@/lib/labs/core/verbs";
import {
  ACID,
  BALANCE,
  CARBONATE_G,
  COOL_C,
  COOL_TAU_S,
  HEAT_AGAIN_S,
  HEAT_TAU_S,
  HOT_LIFT_G,
  HOT_PLATE,
  MAX_DRY_WEIGHINGS,
  NACL_MOLAR_MASS,
  ROOM_C,
  SPATTER_PER_S,
  TOO_MUCH_ACID,
  variantById,
  WARM_C,
  type Setting,
} from "./constants";
import type { Randomized } from "./randomize";

// The stoichiometry lab as a pure model (docs/labs/lab-framework.md §7;
// docs/labs/stoichiometry-lab.md): what each action does to the bench, why
// it's refused, and what goes in the attempt's log. No React, no timers, no
// 3D.
//
// The bench: a balance, an evaporating dish, a jar of the carbonate with a
// scoop, a dropper bottle of 3 M HCl, a hot plate (Off / Low / Medium /
// High), crucible tongs and a heat-proof mat to cool on.
//
// Guided refuses what Salty would stop (acid without goggles, heating on
// High with liquid in the dish, heating while it's still fizzing, a hot
// dish by hand, weighing it hot, a misread) and logs it; free play lets the
// student do it, logs the same events, and the yield shows what it did.

export type Mode = "guided" | "free_play";
export type DishAt = "mat" | "balance" | "hotplate";
/** The rows of the data table: the dish, the dish with the carbonate, and each dry weighing. */
export type Rows = { dishG: number | null; dishCarbonateG: number | null; dryG: number[] };
export type MassField = "dish" | "dish_carbonate" | "dry";

export type Bench = {
  mode: Mode;
  r: Randomized;
  /** Seconds since the start (tick). */
  time: number;
  goggles: boolean;
  dishAt: DishAt;
  /** The dish's temperature, °C. */
  tempC: number;
  plate: Setting;
  /** Scoops in the dish (each is r.scoopsG[i]). */
  scoops: number;
  /** Carbonate not yet reacted, g. */
  carbonateG: number;
  /** HCl added in all, mol. */
  acidMol: number;
  /** Liquid in the dish, mL (the acid's water). */
  liquidML: number;
  /** NaCl in the dish (dissolved, or dry once the liquid's gone), g. */
  saltG: number;
  /** Damp left in salt that looks dry, g. */
  dampG: number;
  /** The liquid has boiled away at least once (the first damp is set then). */
  dried: boolean;
  /** Salt lost to spattering so far, g (for the report). */
  spatteredG: number;
  /** How hard the last squeeze fizzed (0 = not at all; the page shows bubbles). */
  fizz: number;
  /** Seconds the dry dish has been heated since the last dry weighing. */
  heatedSinceWeighing: number;
  /** When what's on the pan last changed, and what the balance showed then. */
  changedAt: number;
  shownBefore: number;
  rows: Rows;
  /** Events logged once per attempt (too much acid). */
  once: string[];
};

export type Action =
  | { type: "goggles" }
  /** Move the dish: with the tongs, or by hand. */
  | { type: "move_dish"; to: DishAt; tongs: boolean }
  /** One scoop of the carbonate into the dish. */
  | { type: "scoop" }
  /** Tip the last scoop back into the jar. */
  | { type: "unscoop" }
  /** Squeeze the dropper bottle: `squeezes` of 0.5 mL each (holding it down squeezes steadily). */
  | { type: "squeeze"; squeezes: number }
  | { type: "plate"; setting: Setting }
  | { type: "record_mass"; field: MassField; typedG: number };

export const REFUSAL_REASONS = [
  "no_goggles",
  "not_on_balance",
  "not_steady",
  "misread",
  "dish_not_empty",
  "weigh_dish_first",
  "carbonate_recorded",
  "too_much_carbonate",
  "amount_out_of_range",
  "nothing_to_unscoop",
  "already_reacting",
  "carbonate_first",
  "acid_on_balance",
  "add_acid_first",
  "still_fizzing",
  "high_spatters",
  "hot_by_hand",
  "already_there",
  "not_dry",
  "weighed_hot",
  "heat_again_first",
  "enough_weighings",
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];
export type Refusal = Refused<RefusalReason>;
export type Done = { patch: Partial<Bench>; events: ModelEvent[] };

const ev = (type: string, detail: Record<string, unknown> = {}): ModelEvent => ({ type, detail });
const refuse = (reason: RefusalReason, events: ModelEvent[] = []): Refusal => ({ refused: reason, events });
const guided = (b: Bench) => b.mode === "guided";
const EPS = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function initialBench(r: Randomized, mode: Mode): Bench {
  return {
    mode,
    r,
    time: 0,
    goggles: false,
    dishAt: "mat",
    tempC: ROOM_C,
    plate: "off",
    scoops: 0,
    carbonateG: 0,
    acidMol: 0,
    liquidML: 0,
    saltG: 0,
    dampG: 0,
    dried: false,
    spatteredG: 0,
    fizz: 0,
    heatedSinceWeighing: 0,
    changedAt: -10,
    shownBefore: 0,
    rows: { dishG: null, dishCarbonateG: null, dryG: [] },
    once: [],
  };
}

// ---------------------------------------------------------------- what the bench shows

export const variantOf = (b: Bench) => variantById(b.r.variant)!;

/** The carbonate scooped in so far, g (reacted or not). */
export const scoopedG = (b: Bench) => b.r.scoopsG.slice(0, b.scoops).reduce((a, g) => a + g, 0);

/** Moles of HCl the carbonate scooped in needs. */
export const acidNeededMol = (b: Bench) => (scoopedG(b) / variantOf(b).molarMass) * variantOf(b).acidPer;

/** What's in the dish, g (without the dish). */
export const contentsG = (b: Bench) => b.carbonateG + b.saltG + b.dampG + b.liquidML * ACID.densityGmL;

/** "Cool to the touch", "Warm" or "Hot". */
export const feel = (tempC: number): "cool" | "warm" | "hot" => (tempC < COOL_C ? "cool" : tempC <= WARM_C ? "warm" : "hot");

/** Warm air rising off a hot dish lifts it a little: the balance reads low. */
export const hotLiftG = (tempC: number) => HOT_LIFT_G * Math.min(1, Math.max(0, (tempC - ROOM_C) / (180 - ROOM_C)));

/** The balance's target reading (what it settles to). */
const panTarget = (b: Bench) => (b.dishAt === "balance" ? r2(b.r.dishG + contentsG(b) - hotLiftG(b.tempC)) : 0);

/** The balance's display: settling for about a second after a change, then steady, to 0.01 g. */
export function balanceShows(b: Bench): { steady: boolean; showing: number } {
  const s = settling(BALANCE.settleSeconds, b.time - b.changedAt, b.shownBefore, panTarget(b));
  return { steady: s.steady, showing: r2(s.showing) };
}

/** The dish looks dry: no liquid left (it may still hold some damp). */
export const looksDry = (b: Bench) => b.dried && b.liquidML <= EPS;
/** Still fizzing: there's liquid, acid has gone in, and carbonate is left. */
export const reacting = (b: Bench) => b.acidMol > EPS && b.carbonateG > EPS;

/** The pan changed: the display settles from what it showed. */
const panChanged = (b: Bench): Partial<Bench> => ({ changedAt: b.time, shownBefore: balanceShows(b).showing });

/** The salt a perfect run would leave (the report's "true" mass): every scoop reacted, nothing lost but what sticks. */
export function trueSaltG(b: Bench) {
  const v = variantOf(b);
  return (scoopedG(b) / v.molarMass) * v.saltPer * NACL_MOLAR_MASS * (1 - b.r.stuck);
}

// ---------------------------------------------------------------- the rules

/** Why the action can't happen now (with any events that count), or null if it can. */
export function check(b: Bench, a: Action): Refusal | null {
  const handsOn = a.type === "scoop" || a.type === "squeeze" || (a.type === "plate" && a.setting !== "off") || a.type === "move_dish";
  if (handsOn && !b.goggles) return refuse("no_goggles", [ev("no_goggles", { action: a.type })]);
  switch (a.type) {
    case "goggles":
      return null;
    case "move_dish": {
      if (a.to === b.dishAt) return refuse("already_there");
      if (!a.tongs && feel(b.tempC) !== "cool") {
        const e = [ev("hot_by_hand", { tempC: Math.round(b.tempC) })];
        return guided(b) ? refuse("hot_by_hand", e) : null;
      }
      return null;
    }
    case "scoop": {
      if (guided(b) && b.dishAt !== "balance") return refuse("not_on_balance");
      if (guided(b) && b.rows.dishG === null) return refuse("weigh_dish_first");
      if (b.rows.dishCarbonateG !== null && guided(b)) return refuse("carbonate_recorded");
      if (b.acidMol > EPS || b.dried) return refuse("already_reacting");
      const next = b.r.scoopsG[b.scoops];
      if (next === undefined || scoopedG(b) + next > CARBONATE_G.max + EPS) return refuse("too_much_carbonate");
      return null;
    }
    case "unscoop":
      if (b.scoops === 0) return refuse("nothing_to_unscoop");
      if (b.acidMol > EPS || b.dried) return refuse("already_reacting");
      if (b.rows.dishCarbonateG !== null && guided(b)) return refuse("carbonate_recorded");
      return null;
    case "squeeze":
      if (b.dishAt === "balance" && guided(b)) return refuse("acid_on_balance");
      if (guided(b) && b.rows.dishCarbonateG === null) return refuse("carbonate_first");
      return null;
    case "plate": {
      if (a.setting === "off" || a.setting === b.plate) return null;
      const liquid = b.liquidML > EPS;
      if (guided(b) && b.dishAt === "hotplate" && b.acidMol <= EPS) return refuse("add_acid_first");
      if (b.dishAt === "hotplate" && liquid && reacting(b)) {
        const e = [ev("acid_stopped_early", { carbonateLeftG: r2(b.carbonateG) })];
        if (guided(b)) return refuse("still_fizzing", e);
      }
      if (b.dishAt === "hotplate" && liquid && a.setting === "high" && guided(b)) return refuse("high_spatters", [ev("heated_on_high")]);
      return null;
    }
    case "record_mass": {
      if (b.dishAt !== "balance") return refuse("not_on_balance");
      if (waitUntilSteady(balanceShows(b))) return refuse("not_steady", [ev("reading_unsettled", { field: a.field })]);
      if (a.field === "dish") {
        if (contentsG(b) > EPS) return refuse("dish_not_empty");
      } else if (a.field === "dish_carbonate") {
        if (b.rows.dishG === null && guided(b)) return refuse("weigh_dish_first");
        const g = scoopedG(b);
        const range = guided(b) ? { min: CARBONATE_G.aimMin, max: CARBONATE_G.aimMax } : CARBONATE_G;
        if (g < range.min - EPS || g > range.max + EPS) return refuse("amount_out_of_range");
        if (b.acidMol > EPS) return refuse("already_reacting");
      } else {
        if (!looksDry(b)) return refuse("not_dry");
        if (b.rows.dryG.length >= MAX_DRY_WEIGHINGS) return refuse("enough_weighings");
        if (guided(b) && b.rows.dryG.length > 0 && b.heatedSinceWeighing < HEAT_AGAIN_S - EPS) return refuse("heat_again_first");
        if (guided(b) && feel(b.tempC) !== "cool") return refuse("weighed_hot", [ev("weighed_hot", { tempC: Math.round(b.tempC) })]);
      }
      if (!guided(b)) return null;
      const shown = balanceShows(b).showing;
      if (Math.abs(a.typedG - shown) > BALANCE.resolutionG + EPS) {
        return refuse("misread", [ev("reading_rejected", { field: a.field, index: a.field === "dry" ? b.rows.dryG.length : 0, typed: a.typedG, reason: "misread" })]);
      }
      return null;
    }
  }
}

/** The acid reacts with what carbonate is left; returns what changed and how hard it fizzed. */
function addAcid(b: Bench, squeezes: number): Partial<Bench> & { fizz: number } {
  const v = variantOf(b);
  const mlIn = squeezes * ACID.squeezeML;
  const molIn = (mlIn / 1000) * ACID.molar;
  const carbonateMol = b.carbonateG / v.molarMass;
  const reacts = Math.min(carbonateMol, molIn / v.acidPer);
  const saltIn = reacts * v.saltPer * NACL_MOLAR_MASS * (1 - b.r.stuck);
  return {
    acidMol: b.acidMol + molIn,
    liquidML: b.liquidML + mlIn,
    carbonateG: Math.max(0, b.carbonateG - reacts * v.molarMass),
    saltG: b.saltG + saltIn,
    fizz: carbonateMol > EPS ? Math.min(1, reacts / Math.max(carbonateMol, EPS)) + (reacts > EPS ? 0.2 : 0) : 0,
  };
}

/** What the action does (call `check` first). */
export function perform(b: Bench, a: Action): Done {
  switch (a.type) {
    case "goggles":
      return { patch: putOnGoggles(), events: [ev("goggles_on")] };
    case "move_dish": {
      const events: ModelEvent[] = [];
      if (!a.tongs && feel(b.tempC) !== "cool") events.push(ev("hot_by_hand", { tempC: Math.round(b.tempC) }));
      const pan = a.to === "balance" || b.dishAt === "balance" ? panChanged(b) : {};
      return { patch: { ...pan, dishAt: a.to }, events };
    }
    case "scoop": {
      const g = b.r.scoopsG[b.scoops];
      return { patch: { ...panChanged(b), scoops: b.scoops + 1, carbonateG: b.carbonateG + g }, events: [ev("scooped", { g })] };
    }
    case "unscoop": {
      const g = b.r.scoopsG[b.scoops - 1];
      return { patch: { ...panChanged(b), scoops: b.scoops - 1, carbonateG: Math.max(0, b.carbonateG - g) }, events: [ev("unscooped", { g })] };
    }
    case "squeeze": {
      const next = { ...b, ...addAcid(b, a.squeezes) };
      const events = [ev("acid_added", { squeezes: a.squeezes, fizz: Math.round(next.fizz * 100) / 100 })];
      const once = [...b.once];
      if (!once.includes("too_much_acid") && scoopedG(b) > EPS && next.acidMol > acidNeededMol(b) * TOO_MUCH_ACID + EPS) {
        events.push(ev("too_much_acid", { times: Math.round((next.acidMol / acidNeededMol(b)) * 10) / 10 }));
        once.push("too_much_acid");
      }
      const pan = b.dishAt === "balance" ? panChanged(b) : {};
      return { patch: { ...pan, acidMol: next.acidMol, liquidML: next.liquidML, carbonateG: next.carbonateG, saltG: next.saltG, fizz: next.fizz, once }, events };
    }
    case "plate": {
      const events: ModelEvent[] = [ev("plate", { setting: a.setting })];
      if (!guided(b) && a.setting !== "off" && b.dishAt === "hotplate" && b.liquidML > EPS) {
        if (reacting(b)) events.push(ev("acid_stopped_early", { carbonateLeftG: r2(b.carbonateG) }));
        if (a.setting === "high") events.push(ev("heated_on_high"));
      }
      return { patch: { plate: a.setting }, events };
    }
    case "record_mass": {
      const events: ModelEvent[] = [];
      if (!guided(b) && a.field === "dry" && feel(b.tempC) !== "cool") events.push(ev("weighed_hot", { tempC: Math.round(b.tempC) }));
      events.push(ev("reading_taken", { field: a.field, index: a.field === "dry" ? b.rows.dryG.length : 0, value: a.typedG, accepted: true }));
      const rows: Rows =
        a.field === "dish"
          ? { ...b.rows, dishG: a.typedG }
          : a.field === "dish_carbonate"
            ? { ...b.rows, dishCarbonateG: a.typedG }
            : { ...b.rows, dryG: [...b.rows.dryG, a.typedG] };
      return { patch: { rows, heatedSinceWeighing: a.field === "dry" ? 0 : b.heatedSinceWeighing }, events };
    }
  }
}

/** Time passes: the plate heats the dish and boils the liquid off (spattering on High); off the plate it cools. */
export function advance(b: Bench, dt: number): Done {
  const on = b.dishAt === "hotplate" && b.plate !== "off";
  const events: ModelEvent[] = [];
  const patch: Partial<Bench> = { time: b.time + dt, fizz: Math.max(0, b.fizz - dt * 0.8) };
  // Temperature: toward the plate's (never above 100 °C with liquid in), or the room's.
  const target = on ? (b.liquidML > EPS ? Math.min(100, HOT_PLATE[b.plate as keyof typeof HOT_PLATE].tempC) : HOT_PLATE[b.plate as keyof typeof HOT_PLATE].tempC) : ROOM_C;
  const tau = on ? HEAT_TAU_S : COOL_TAU_S;
  patch.tempC = target + (b.tempC - target) * Math.exp(-dt / tau);
  if (on) {
    const p = HOT_PLATE[b.plate as keyof typeof HOT_PLATE];
    if (b.liquidML > EPS) {
      // Boiling off; on High, salt jumps out with the bubbles.
      const left = Math.max(0, b.liquidML - p.evaporateMLs * dt);
      let salt = b.saltG;
      if (b.plate === "high") {
        const lost = b.saltG * SPATTER_PER_S * dt;
        salt -= lost;
        patch.spatteredG = b.spatteredG + lost;
      }
      patch.saltG = salt;
      patch.liquidML = left;
      // Dry at last: it looks dry, but holds a little damp (the first time only).
      if (left <= EPS) {
        patch.liquidML = 0;
        if (!b.dried) {
          patch.dried = true;
          patch.dampG = salt * b.r.firstDamp;
          events.push(ev("looks_dry", { setting: b.plate }));
        }
      }
    } else if (b.dried) {
      patch.dampG = Math.max(0, b.dampG - p.dryGs * dt);
      patch.heatedSinceWeighing = b.heatedSinceWeighing + dt;
    }
  }
  // The balance drifts as a dish on it cools (no settling: it's slow).
  return { patch, events };
}

export const stoichiometryModel: LabModel<Bench, Action, RefusalReason, null> = {
  apply(b, a) {
    const no = check(b, a);
    if (no) return no;
    const done = perform(b, a);
    return { state: { ...b, ...done.patch }, events: done.events };
  },
  tick(b, _controls, dt) {
    const done = advance(b, dt);
    return { state: { ...b, ...done.patch }, events: done.events };
  },
};
