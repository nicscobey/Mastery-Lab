import * as THREE from "three";
import { reading, soluble, type ToolId } from "@/lib/labs/investigation/bench";
import { SUB, shows } from "@/lib/labs/investigation/chem";
import type { Jar, TestId } from "@/lib/labs/investigation/constants";
import type { FittedGrip } from "../shell/hands/grips";
import { hold } from "../shell/hands/holding";
import { SCOOP_PINCH } from "../stoichiometry/grips";

// What the bench is showing, outside React so it can change every frame:
// the scene the lab page sets (which test, what's been done), the action
// playing now, and how much of everything there is. The bench only draws
// this; the rules are in lib/labs/investigation/bench.ts. One bench a page,
// as the pick store and the hands have. No React.

export type Scene = {
  /** A test is on the bench (doing it, or deciding what it rules out). */
  testing: boolean;
  /** The student is choosing a test: the things on the bench pick one. */
  choosing: boolean;
  test: TestId | null;
  ran: readonly TestId[];
  log: readonly ToolId[];
  done: boolean;
  /** A new number whenever the bench starts clean. */
  run: number;
  jar: Jar;
};
const listeners = new Set<() => void>();
let current: Scene = { testing: false, choosing: false, test: null, ran: [], log: [], done: false, run: 0, jar: { jar: "NaCl", powderG: 2, baseG: 148.37 } };
export const scene = {
  get: () => current,
  set(next: Scene) {
    current = next;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- the action playing now

/** The action playing, how far into it (seconds), and every action the bench has begun so far. `stopAt` is a test tool: hold it there. */
export const playing = { t: 100, tool: null as ToolId | null, shown: [] as ToolId[], run: -1, stopAt: null as number | null };
/** How long each action takes on the bench, the hand's way there not counted. */
const LASTS: Record<ToolId, number> = { powder: 1.5, water: 2.2, rod: 2.8, filter: 4, acid: 2.1, carbonate: 2.1, tester: 1, burner: 1.7, wire: 2, dish: 1.3 };
/** Seconds since action `n` (counting from 0) began: 0 while it's still waiting its turn. */
export const sinceAction = (n: number) => (playing.shown.length === n + 1 ? playing.t : 0);
export const didShow = (a: ToolId) => playing.shown.includes(a);

export const ease = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
/** 0, up to 1 by `up` seconds, back to 0 from `down` to `end`: a tool that goes somewhere and comes back. */
export const trip = (a: ToolId, up: number, down: number, end: number) =>
  playing.tool !== a || playing.t >= end ? 0 : playing.t < up ? ease(playing.t / up) : playing.t < down ? 1 : 1 - ease((playing.t - down) / (end - down));
/** 0 to 1 between two moments of an action (1 whenever that action isn't the one playing). */
export const between = (a: ToolId, start: number, end: number) => (playing.tool !== a ? 1 : ease((playing.t - start) / (end - start)));

/** Plays the student's actions one after another, each once the hand has hold of its tool. True once the last one is well under way. */
export function advance(dt: number): boolean {
  const s = current;
  const log = s.testing ? s.log : [];
  const lasts = () => (playing.tool ? LASTS[playing.tool] : 0);
  if (s.run !== playing.run || log.length < playing.shown.length || reducedMotion()) Object.assign(playing, { run: s.run, shown: [...log], tool: log.at(-1) ?? null, t: 100 });
  else if (playing.t >= lasts() && log.length > playing.shown.length) {
    playing.tool = log[playing.shown.length];
    playing.shown = [...playing.shown, playing.tool];
    playing.t = 0;
  }
  const tool = playing.tool;
  // The wires stay in the liquid and the loop in the flame, so the hand stays with them.
  const stays = tool === "tester" || tool === "wire";
  let there = true;
  if (tool && (playing.t < lasts() || stays)) there = tool === "filter" ? (playing.t < 2.7 ? grab("filter") : playing.t < 3.95 ? grab("catch") : true) : grab(tool);
  // A little quicker when the next one is already waiting.
  if (there) playing.t = Math.min(playing.t + Math.min(dt, 0.1) * (log.length > playing.shown.length ? 1.6 : 1), playing.stopAt ?? Infinity);
  // The camera goes in once the last action is well under way, not while the hand is still reaching.
  return s.testing && s.done && playing.shown.length === log.length && playing.t > (tool === "wire" ? 1.1 : 0.45);
}

/** What the balance shows now. */
export function balanceNow() {
  if (!current.testing || current.test !== "weigh") return { grams: 0, steady: true };
  return reading(current.jar, playing.shown, playing.tool === "dish" ? playing.t : 100);
}

// ---------------------------------------------------------------- the hand

/** A thin handle: the scoop's pinch fits it, and can turn round it. */
export const STICK: FittedGrip = { ...SCOOP_PINCH, tool: "stick", turn: { axis: new THREE.Vector3(1, 0, 0) } };
/** For a tool that stands up: its long way along the grip's own x. */
export const UPRIGHT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
/** Where a thing is held: `thing`, moved along to the part the hand takes, and turned to the grip. */
export type Handle = { grip: FittedGrip; thing: THREE.Object3D; at?: THREE.Vector3; turn?: THREE.Quaternion };
const handles = new Map<string, Handle>();
export function addHandle(id: string, h: Handle) {
  handles.set(id, h);
  return () => {
    if (handles.get(id) === h) handles.delete(id);
  };
}
const held = new THREE.Object3D();
const along = new THREE.Vector3();
/** Asks for the hand on a tool; true once it's there. */
function grab(id: string): boolean {
  const h = handles.get(id);
  if (!h) return true;
  held.quaternion.copy(h.thing.quaternion);
  held.position.copy(h.thing.position);
  if (h.at) held.position.add(along.copy(h.at).applyQuaternion(h.thing.quaternion));
  if (h.turn) held.quaternion.multiply(h.turn);
  return hold(id, h.grip, held);
}

// ---------------------------------------------------------------- how much of everything there is

/** mL in each beaker (`main`, `caught` after filtering), and 0 to 1 of everything else. */
export const levels = { main: 0, caught: 0, heap: 0, haze: 0, solid: 0, fizz: 0, paper: 0, dish: 0, bulb: 0, yellow: 0, flame: 0, stand: 0 };
type Level = keyof typeof levels;
/** Seconds into an action before anything it changes starts to change. */
const WAITS: Partial<Record<ToolId, number>> = { powder: 0.75, water: 0.55, rod: 0.2, carbonate: 0.6, acid: 0.6, tester: 0.8, wire: 1.9, burner: 0.7 };

/** Every level eases toward what the scene says it is. */
export function settleLevels(dt: number) {
  const s = current;
  const { jar } = s.jar;
  const { tool, t } = playing;
  const did = (a: ToolId) => s.testing && didShow(a);
  const early = (a: ToolId, until: number) => tool === a && t < until;
  const weigh = s.testing && s.test === "weigh";
  const gas = !!SUB[jar].molarMass;
  const dissolves = soluble(jar);
  const stirred = did("rod");
  const acid = did("acid");
  const tipped = did("dish");
  const filtered = did("filter");
  const poured = filtered && !early("filter", 0.9);
  const fizzing = (acid && !early("acid", 0.7)) || (tipped && !early("dish", 0.75));
  const mL = weigh ? 100 + (tipped ? 1 : 0) : (did("water") ? 90 : 0) + (acid ? 28 : 0) + (did("carbonate") ? 32 : 0);
  const heapInWeigh = tipped && !gas && !dissolves ? 1 : 0;
  const heapInBeaker = !did("powder") || poured || (stirred && dissolves) ? 0 : acid && gas ? 0.15 : 1;
  const stirring = tool === "rod" && t < 2.4 && s.testing;
  /** Each level's goal, and how fast it gets there. */
  const goals: Record<Level, [number, number]> = {
    main: [poured ? 0 : mL, 3],
    caught: [poured ? mL : 0, 3],
    heap: [weigh ? heapInWeigh : heapInBeaker, stirred ? 1.1 : acid ? 0.6 : 7],
    haze: [stirring ? (dissolves ? 0.28 : 0.6) : stirred && !dissolves && !poured ? 0.1 : fizzing && gas ? 0.12 : 0, 1.6],
    solid: [did("carbonate") && shows("mix", jar) ? 1 : 0, 0.9],
    fizz: [fizzing && gas ? (weigh ? (t < 5.4 ? 1 : 0) : t < 7 ? 1 : 0.45) : 0, 3],
    paper: [poured && !dissolves ? 1 : 0, 2],
    dish: [weigh && did("powder") && !(tipped && !early("dish", 0.5)) ? 1 : 0, 9],
    bulb: [did("tester") && shows("conduct", jar) ? 1 : 0, 7],
    flame: [did("burner") ? 1 : 0, 6],
    yellow: [did("wire") && shows("flame", jar) ? 1 : 0, 5],
    stand: [filtered ? 1 : 0, 9],
  };
  const waiting = tool !== null && t < (WAITS[tool] ?? 0);
  for (const k of Object.keys(goals) as Level[]) {
    const [goal, speed] = goals[k];
    if (t >= 99 || (!s.testing && k !== "flame")) levels[k] = goal;
    else if (!waiting) levels[k] += (goal - levels[k]) * (1 - Math.exp(-Math.min(dt, 0.1) * speed));
  }
}
