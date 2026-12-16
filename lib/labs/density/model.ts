import type { LabModel, ModelEvent, Refused } from "@/lib/labs/core/model";
import { settling } from "@/lib/labs/core/sim/instrument";
import { pour, putOnGoggles, slideInSolid, tare, waitUntilSteady } from "@/lib/labs/core/verbs";
import { BALANCE, BOAT_G, CYLINDER, READABLE_FILL, SPLASH_ML } from "./constants";
import type { BenchSetup } from "./randomize";

// The density lab as a pure model (docs/labs/lab-framework.md §7;
// docs/labs/density-lab.md): what each action does to the bench, why it's
// refused, and what goes in the attempt's log. No React, no timers, no 3D.
//
// The bench: a balance with a weigh boat, three samples of one metal, a
// 100 mL graduated cylinder with its starting water, a beaker of water and
// a wash bottle (both pour, the shared verb), the sink and a paper towel.
//
// Guided refuses what Salty would stop (a misread, an untared balance, a
// wet sample, a reading from above, a second sample in at once) and logs
// it; free play records what the student does, and logs the same events.

export type Mode = "guided" | "free_play";
export type Place = "dish" | "balance" | "carried" | "cylinder" | "towel";
export type SampleState = { at: Place; wet: boolean };
export type Row = { massG: number | null; initialML: number | null; finalML: number | null };
export type VolumeField = "initialML" | "finalML";

export type Bench = {
  mode: Mode;
  /** The samples and starting water (never the metal). */
  r: BenchSetup;
  /** Seconds since the start (tick). */
  time: number;
  goggles: boolean;
  /** The weigh boat is on the balance. */
  boat: boolean;
  /** Subtracted from what's on the pan (set by Tare; cleared when the boat comes off). */
  tareG: number;
  /** When what's on the pan last changed, and what the balance showed then (it settles from there). */
  changedAt: number;
  shownBefore: number;
  samples: SampleState[];
  /** Water in the cylinder, mL (not counting the samples in it). */
  waterML: number;
  /** A sample was dropped in since the cylinder was last emptied: its readings can't be trusted. */
  splashed: number | null;
  /** The camera is at the cylinder's eye level (the page's view). */
  eyeLevel: boolean;
  rows: Row[];
};

export type Action =
  | { type: "goggles" }
  | { type: "boat"; on: boolean }
  | { type: "tare" }
  | { type: "to_balance"; sample: number }
  /** Take what's on the balance off it (the boat with its sample, or the sample alone): to carry it to the cylinder. */
  | { type: "lift" }
  | { type: "record_mass"; sample: number; typedG: number }
  /** Pour from the beaker of water, or (`wash`) a little from the wash bottle to bring the level to a line. */
  | { type: "pour"; mL: number; wash?: boolean }
  /** Pour the cylinder out into the sink: the samples in it come out wet, onto the paper towel. */
  | { type: "empty" }
  | { type: "dry"; sample: number }
  | { type: "slide"; sample: number; tilted: boolean }
  | { type: "view"; eyeLevel: boolean }
  | { type: "record_volume"; sample: number; field: VolumeField; typedML: number };

export const REFUSAL_REASONS = [
  "no_goggles",
  "no_boat",
  "balance_busy",
  "nothing_on_balance",
  "not_steady",
  "not_tared",
  "wet_sample",
  "misread",
  "wrong_sample",
  "not_eye_level",
  "splashed",
  "would_overflow",
  "one_at_a_time",
  "mass_first",
  "initial_first",
  "no_water",
  "already_in",
  "not_in",
  "already_dry",
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];
export type Refusal = Refused<RefusalReason>;
export type Done = { patch: Partial<Bench>; events: ModelEvent[] };

const ev = (type: string, detail: Record<string, unknown> = {}): ModelEvent => ({ type, detail });
const refuse = (reason: RefusalReason, events: ModelEvent[] = []): Refusal => ({ refused: reason, events });
const guided = (b: Bench) => b.mode === "guided";
const EPS = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function initialBench(r: BenchSetup, mode: Mode): Bench {
  return {
    mode,
    r,
    time: 0,
    goggles: false,
    boat: false,
    tareG: 0,
    changedAt: -10,
    shownBefore: 0,
    samples: r.samples.map(() => ({ at: "dish", wet: false })),
    waterML: r.startWaterML,
    splashed: null,
    eyeLevel: false,
    rows: r.samples.map(() => ({ massG: null, initialML: null, finalML: null })),
  };
}

// ---------------------------------------------------------------- what the instruments show

/** What's on the pan, g (the boat, and the sample on the balance). */
export const onPanG = (b: Bench) => (b.boat ? BOAT_G : 0) + b.samples.reduce((m, s, i) => (s.at === "balance" ? m + b.r.samples[i].massG : m), 0);

/** The balance's display: settling for about a second after a change, then steady, to 0.01 g. */
export function balanceShows(b: Bench): { steady: boolean; showing: number } {
  const target = r2(onPanG(b) - b.tareG);
  const s = settling(BALANCE.settleSeconds, b.time - b.changedAt, b.shownBefore, target);
  return { steady: s.steady, showing: r2(s.showing) };
}

/** The water level in the cylinder, mL (its water and the samples in it). */
export const levelML = (b: Bench) => b.waterML + b.samples.reduce((v, s, i) => (s.at === "cylinder" ? v + b.r.samples[i].volumeML : v), 0);

/** The pan changed (something on or off): the display settles from what it showed. */
const panChanged = (b: Bench): Partial<Bench> => ({ changedAt: b.time, shownBefore: balanceShows(b).showing });

const sampleOnBalance = (b: Bench) => b.samples.findIndex((s) => s.at === "balance");
const inCylinder = (b: Bench) => b.samples.flatMap((s, i) => (s.at === "cylinder" ? [i] : []));

// ---------------------------------------------------------------- the rules

/** Why the action can't happen now (with any events that count), or null if it can. */
export function check(b: Bench, a: Action): Refusal | null {
  const handsOn = a.type === "to_balance" || a.type === "pour" || a.type === "empty" || a.type === "slide" || a.type === "dry";
  if (handsOn && !b.goggles) return refuse("no_goggles", [ev("no_goggles", { action: a.type })]);
  switch (a.type) {
    case "goggles":
    case "view":
    case "boat":
      return null;
    case "tare": {
      const no = tare({ steady: balanceShows(b).steady, onPanG: onPanG(b) });
      return "refused" in no ? refuse("not_steady") : null;
    }
    case "to_balance":
      if (sampleOnBalance(b) >= 0) return refuse("balance_busy");
      if (b.samples[a.sample].at === "cylinder") return refuse("already_in");
      if (guided(b) && !b.boat) return refuse("no_boat");
      return null;
    case "lift":
      return !b.boat && sampleOnBalance(b) < 0 ? refuse("nothing_on_balance") : null;
    case "record_mass": {
      if (b.samples[a.sample].at !== "balance") return refuse("wrong_sample");
      if (waitUntilSteady(balanceShows(b))) return refuse("not_steady", [ev("reading_unsettled", { instrument: "balance", sample: a.sample })]);
      if (!guided(b)) return null;
      const shown = balanceShows(b).showing;
      const trueMass = b.r.samples[a.sample].massG;
      if (Math.abs(shown - trueMass) > EPS) return refuse("not_tared", [ev("not_tared", { sample: a.sample, showing: shown })]);
      if (b.samples[a.sample].wet) return refuse("wet_sample", [ev("wet_sample", { sample: a.sample })]);
      if (Math.abs(a.typedG - shown) > BALANCE.resolutionG + EPS) {
        return refuse("misread", [ev("reading_rejected", { instrument: "balance", sample: a.sample, typed: a.typedG, reason: "misread" })]);
      }
      return null;
    }
    case "pour": {
      const no = pour({ full: levelML(b) + a.mL > CYLINDER.capacityML + EPS, outletOpen: false });
      return no ? refuse("would_overflow") : null;
    }
    case "empty":
      return b.waterML <= EPS && inCylinder(b).length === 0 ? refuse("no_water") : null;
    case "dry":
      return b.samples[a.sample].wet ? null : refuse("already_dry");
    case "slide": {
      const s = b.samples[a.sample];
      if (s.at === "cylinder") return refuse("already_in");
      if (b.waterML <= EPS) return refuse("no_water");
      if (levelML(b) + b.r.samples[a.sample].volumeML > CYLINDER.capacityML + EPS) return refuse("would_overflow");
      if (guided(b)) {
        if (b.rows[a.sample].massG === null) return refuse("mass_first");
        if (b.rows[a.sample].initialML === null) return refuse("initial_first");
        if (inCylinder(b).length > 0) return refuse("one_at_a_time", [ev("samples_together", { sample: a.sample })]);
      }
      return null;
    }
    case "record_volume": {
      const inNow = b.samples[a.sample].at === "cylinder";
      if (a.field === "finalML" && !inNow) return refuse("not_in");
      if (a.field === "initialML" && inNow) return refuse("already_in");
      if (b.waterML <= EPS) return refuse("no_water");
      if (!b.eyeLevel && guided(b)) return refuse("not_eye_level", [ev("parallax_reading", { sample: a.sample, field: a.field })]);
      if (!guided(b)) return null;
      if (a.field === "finalML" && b.splashed !== null) return refuse("splashed");
      if (Math.abs(a.typedML - levelML(b)) > CYLINDER.toleranceML + EPS) {
        return refuse("misread", [ev("reading_rejected", { instrument: "cylinder", sample: a.sample, field: a.field, typed: a.typedML, reason: "misread" })]);
      }
      return null;
    }
  }
}

/** What the action does (call `check` first). */
export function perform(b: Bench, a: Action): Done {
  switch (a.type) {
    case "goggles":
      return { patch: putOnGoggles(), events: [ev("goggles_on")] };
    case "view":
      return { patch: { eyeLevel: a.eyeLevel }, events: [] };
    case "boat": {
      if (a.on === b.boat) return { patch: {}, events: [] };
      // The boat comes off with whatever is in it; the tare goes with it (the balance reads 0.00 empty again).
      const samples = b.samples.map((s) => (s.at === "balance" && !a.on ? { ...s, at: "carried" as const } : s));
      return { patch: { ...panChanged(b), boat: a.on, tareG: a.on ? b.tareG : 0, samples }, events: [] };
    }
    case "tare":
      return { patch: { ...panChanged(b), tareG: onPanG(b), shownBefore: balanceShows(b).showing }, events: [ev("tared", { offsetG: r2(onPanG(b)) })] };
    case "to_balance":
      return { patch: { ...panChanged(b), samples: b.samples.map((s, i) => (i === a.sample ? { ...s, at: "balance" as const } : s)) }, events: [] };
    case "lift": {
      const samples = b.samples.map((s) => (s.at === "balance" ? { ...s, at: "carried" as const } : s));
      return { patch: { ...panChanged(b), boat: false, tareG: 0, samples }, events: [] };
    }
    case "record_mass": {
      const shown = balanceShows(b).showing;
      const events = [ev("reading_taken", { instrument: "balance", sample: a.sample, value: a.typedG, accepted: true })];
      // Free play records what's typed, and says what was wrong with it.
      if (!guided(b)) {
        if (Math.abs(shown - b.r.samples[a.sample].massG) > EPS) events.unshift(ev("not_tared", { sample: a.sample, showing: shown }));
        if (b.samples[a.sample].wet) events.unshift(ev("wet_sample", { sample: a.sample }));
      }
      return { patch: { rows: b.rows.map((r, i) => (i === a.sample ? { ...r, massG: a.typedG } : r)) }, events };
    }
    case "pour":
      return { patch: { waterML: b.waterML + a.mL }, events: [ev("poured", { from: a.wash ? "wash_bottle" : "beaker", mL: a.mL })] };
    case "empty": {
      // A splashed trial starts over: its readings are cleared.
      const rows = b.splashed === null ? b.rows : b.rows.map((r, i) => (i === b.splashed ? { ...r, initialML: null, finalML: null } : r));
      const samples = b.samples.map((s) => (s.at === "cylinder" ? { at: "towel" as const, wet: true } : s));
      return { patch: { waterML: 0, splashed: null, samples, rows }, events: [ev("emptied")] };
    }
    case "dry":
      return { patch: { samples: b.samples.map((s, i) => (i === a.sample ? { at: s.at === "towel" ? ("dish" as const) : s.at, wet: false } : s)) }, events: [] };
    case "slide": {
      const { splashed } = slideInSolid({ tilted: a.tilted });
      const samples = b.samples.map((s, i) => (i === a.sample ? { ...s, at: "cylinder" as const } : s));
      const events: ModelEvent[] = [];
      if (!guided(b) && inCylinder(b).length > 0) events.push(ev("samples_together", { sample: a.sample }));
      if (splashed) events.push(ev("dropped_sample", { sample: a.sample }));
      const leftBalance = b.samples[a.sample].at === "balance" ? panChanged(b) : {};
      return {
        patch: { ...leftBalance, samples, waterML: splashed ? Math.max(0, b.waterML - SPLASH_ML) : b.waterML, splashed: splashed ? a.sample : b.splashed },
        events,
      };
    }
    case "record_volume": {
      const events: ModelEvent[] = [];
      if (!guided(b) && !b.eyeLevel) events.push(ev("parallax_reading", { sample: a.sample, field: a.field }));
      // A sample started with the water too low to read well, or high enough to overflow (a slip, not refused).
      if (a.field === "initialML" && (b.waterML < READABLE_FILL.minML - EPS || b.waterML > READABLE_FILL.maxML + EPS)) {
        events.push(ev("unreadable_level", { sample: a.sample, levelML: b.waterML }));
      }
      events.push(ev("reading_taken", { instrument: "cylinder", sample: a.sample, field: a.field, value: a.typedML, accepted: true }));
      return { patch: { rows: b.rows.map((r, i) => (i === a.sample ? { ...r, [a.field]: a.typedML } : r)) }, events };
    }
  }
}

export const densityModel: LabModel<Bench, Action, RefusalReason, null> = {
  apply(b, a) {
    const no = check(b, a);
    if (no) return no;
    const done = perform(b, a);
    return { state: { ...b, ...done.patch }, events: done.events };
  },
  tick(b, _controls, dt) {
    return { state: { ...b, time: b.time + dt }, events: [] };
  },
};
