import { massAfter, massBefore, type ToolId } from "../bench";
import { SUB, fits, gasOf, shows } from "../chem";
import { ALL_CHECKS, CASE_CHECK, INTRO_CHECKS, TEST_CHECKS } from "../checks";
import type { Jar, SubId, TestId } from "../constants";
import { act, alive, eventOf, freshState, type Action, type Guess, type State } from "../model";

// Plays a whole investigation, for the tests here and the browser tests.

export const rightOption = (id: string) => ALL_CHECKS.find((c) => c.id === id)!.options.find((o) => !o.help)!.id;
export const wrongOption = (id: string) => ALL_CHECKS.find((c) => c.id === id)!.options.find((o) => o.help)!.id;
export const toolOrder = (t: TestId, jar: SubId): ToolId[] =>
  ({
    water: ["powder", "water", "rod"],
    conduct: ["water", "powder", "rod", ...(jar === "CaCO3" ? ["filter"] : []), "tester"],
    acid: ["powder", "acid"],
    mix: ["powder", "water", "rod", ...(jar === "CaCO3" ? ["filter"] : []), "carbonate"],
    flame: ["burner", "powder", "water", "rod", "wire"],
    weigh: ["powder", "dish"],
  })[t] as ToolId[];

export type Played = { state: State; events: { type: string; detail: Record<string, unknown> }[]; refused: Action[] };

export function player(j: Jar) {
  const p: Played = { state: freshState(), events: [], refused: [] };
  const go = (a: Action) => {
    const r = act(p.state, a, j);
    p.state = r.state;
    if (r.did) p.events.push(eventOf(a));
    else p.refused.push(a);
    return r.did;
  };
  const check = (id: string, wrong: boolean) => {
    if (wrong) go({ type: "check_answered", id, pick: wrongOption(id) });
    go({ type: "check_answered", id, pick: rightOption(id) });
  };
  const guessesFor = (t: TestId, wrong: boolean) => {
    const g: Partial<Record<SubId, Guess>> = {};
    for (const s of alive(p.state)) {
      const yes = shows(t, s) !== wrong;
      g[s] = { v: yes ? "y" : "n", ...(t === "weigh" && yes ? { g: SUB[s].molarMass ? String(gasOf(s, j.powderG).toPrecision(3)) : "1" } : {}) };
    }
    return g;
  };
  /** One test, planned, done and ruled on; `wrong`: a mistake at every step first. */
  const runTest = (t: TestId, wrong = false) => {
    go({ type: "test_picked", test: t });
    if (wrong) go({ type: "predicted", guesses: guessesFor(t, true) });
    go({ type: "predicted", guesses: guessesFor(t, false) });
    check(TEST_CHECKS[t].before.id, wrong);
    go({ type: "test_run" });
    for (const tool of toolOrder(t, j.jar)) {
      go({ type: "tool_used", tool });
      if (t === "weigh" && tool === "powder") go({ type: "mass_written", which: "before", text: massBefore(j).toFixed(2) });
    }
    if (t === "weigh") {
      go({ type: "mass_written", which: "after", text: massAfter(j).toFixed(2) });
      if (wrong) go({ type: "mass_written", which: "lost", text: massAfter(j).toFixed(2) });
      go({ type: "mass_written", which: "lost", text: `${massBefore(j).toFixed(2)} - ${massAfter(j).toFixed(2)}` });
    } else {
      if (wrong) go({ type: "observed", v: shows(t, j.jar) ? "n" : "y" });
      go({ type: "observed", v: shows(t, j.jar) ? "y" : "n" });
    }
    check(TEST_CHECKS[t].after.id, wrong);
    const left = alive(p.state);
    const out = left.filter((s) => !fits(t, s, j.jar));
    if (wrong) go({ type: "ruled_out", subs: left.filter((s) => !out.includes(s)) });
    go({ type: "ruled_out", subs: out });
  };
  const start = (wrong = false) => {
    for (const c of INTRO_CHECKS) check(c.id, wrong);
    go({ type: "case_started" });
  };
  const makeCase = (wrong = false) => {
    const [run, by] = Object.entries(p.state.out).at(-1) as [SubId, TestId];
    if (wrong) go({ type: "case_made", who: run, run: Object.keys(p.state.out).find((x) => x !== run) as SubId, by });
    go({ type: "case_made", who: j.jar, run, by });
    check(CASE_CHECK.id, wrong);
  };
  return { p, go, runTest, start, makeCase };
}

/** Plays `order` until one substance is left, then makes the case. */
export function playJar(j: Jar, order: readonly TestId[], wrong = false): Played {
  const g = player(j);
  g.start(wrong);
  for (const t of order) if (g.p.state.stage === "pick") g.runTest(t, wrong);
  if (g.p.state.stage === "case") g.makeCase(wrong);
  return g.p;
}
