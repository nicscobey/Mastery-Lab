import { cleanBench, isTool, massAfter, massBefore, applyTool, type Bench } from "./bench";
import { SUB, TESTS, fits, gasMistake, isRightGas, listed, lostOf, saw, shows, typedGrams, would } from "./chem";
import { ALL_CHECKS, CASE_CHECK, INTRO_CHECKS, TEST_CHECKS, isRight } from "./checks";
import { SUBSTANCES, isSub, isTest, type Jar, type SubId, type TestId } from "./constants";

// The investigation as one pure function: what the student does (an event,
// with exactly what they picked or typed) turns one state into the next.
// The page, coming back to a saved attempt, and the server's scoring all
// run the same events through it (`replay`), so nothing the page says about
// being right is ever trusted. Text not sent yet (drafts) isn't here.

export type Stage = "intro" | "pick" | "predict" | "do" | "rule" | "case";
export type Guess = { v: "y" | "n"; g?: string };
/** One test and one substance: "water:NaCl". */
type Pair = `${TestId}:${SubId}`;
export const pair = (t: TestId, s: SubId): Pair => `${t}:${s}`;
export type MassId = "before" | "after" | "lost";
export type HelpId = "hint" | "steps" | "frame";

export type Action =
  | { type: "case_started" }
  | { type: "test_picked"; test: TestId }
  | { type: "test_unpicked" }
  | { type: "help_shown"; what: HelpId }
  | { type: "grams_shown"; sub: SubId }
  | { type: "check_shown"; id: string }
  | { type: "check_answered"; id: string; pick: string }
  | { type: "predicted"; guesses: Partial<Record<SubId, Guess>> }
  | { type: "test_run" }
  | { type: "tool_used"; tool: string }
  | { type: "bench_cleaned" }
  | { type: "observed"; v: "y" | "n" }
  | { type: "mass_written"; which: MassId; text: string }
  | { type: "ruled_out"; subs: SubId[] }
  | { type: "case_made"; who: SubId; run: SubId; by: TestId };

export type State = {
  stage: Stage;
  /** Ruled out, and by which test. */
  out: Partial<Record<SubId, TestId>>;
  ran: TestId[];
  cur: TestId | null;
  /** The last prediction for each pair, the ones that are right, and whether the first try was. */
  guesses: Partial<Record<Pair, Guess>>;
  right: Partial<Record<Pair, true>>;
  firstGuess: Partial<Record<Pair, boolean>>;
  /** Worked CO₂ calculations on show, and wrong tries at each. */
  worked: Partial<Record<SubId, true>>;
  gramMisses: Partial<Record<SubId, number>>;
  /** Ruling out: whether the first decision about each pair was right. */
  firstRule: Partial<Record<Pair, boolean>>;
  bench: Bench;
  /** A new number whenever the bench starts clean, so its drawing starts over. */
  benchRun: number;
  hint: boolean;
  frame: boolean;
  checks: Record<string, { tries: number; pick: string; right: boolean; shown: boolean }>;
  misnamed: boolean;
  /** The case as last made, and whether it holds (then it can be handed in, with the proof). */
  made: { who: SubId; run: SubId; by: TestId } | null;
  proven: boolean;
  /** What to say about the last action, beside the thing it's about. */
  msg: Record<string, string>;
  note: string;
};

export const freshState = (): State => ({
  stage: "intro",
  out: {},
  ran: [],
  cur: null,
  guesses: {},
  right: {},
  firstGuess: {},
  worked: {},
  gramMisses: {},
  firstRule: {},
  bench: cleanBench(),
  benchRun: 0,
  hint: false,
  frame: false,
  checks: {},
  misnamed: false,
  made: null,
  proven: false,
  msg: {},
  note: "",
});

export const alive = (s: State): SubId[] => SUBSTANCES.filter((x) => !s.out[x]);
export const checkRight = (s: State, id: string) => s.checks[id]?.right === true;
export const introDone = (s: State) => INTRO_CHECKS.every((c) => checkRight(s, c.id));
/** Every prediction for the picked test is right. */
export const allPredicted = (s: State) => s.cur !== null && alive(s).every((x) => s.right[pair(s.cur!, x)]);
/** How many different results the picked test would give among what's left (1: it can't rule anything out). */
export const splits = (s: State) => {
  const t = s.cur;
  return t ? new Set(alive(s).map((x) => (t === "weigh" ? (SUB[x].molarMass ?? 0) : shows(t, x)))).size : 0;
};

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
/** What the test shows, inside a sentence. */
export const sawInside = (t: TestId, j: Jar) => (t === "weigh" ? (SUB[j.jar].molarMass ? saw(t, j) : "nothing escaped.") : lower(saw(t, j)));

const near = (a: number, b: number) => Math.abs(a - b) < 0.0051;

/**
 * What an action does: the state after it, and whether it happened (`did`).
 * A refusal only changes what's said, so it isn't logged.
 */
export function act(before: State, a: Action, j: Jar): { state: State; did: boolean } {
  const s: State = { ...before, msg: {}, note: "" };
  const yes = (next: Partial<State>) => ({ state: { ...s, ...next }, did: true });
  const no = (note: string, msg: Record<string, string> = {}) => ({ state: { ...s, note, msg }, did: false });
  const stay = { state: before, did: false };
  const { stage, cur } = before;

  switch (a.type) {
    case "case_started":
      if (stage !== "intro") return stay;
      return introDone(s) ? yes({ stage: "pick" }) : no("Answer the two quick checks first.");

    case "test_picked":
      if ((stage !== "pick" && stage !== "predict") || before.ran.includes(a.test)) return stay;
      return yes({ stage: "predict", cur: a.test });

    case "test_unpicked":
      return stage === "predict" ? yes({ stage: "pick", cur: null }) : stay;

    case "help_shown":
      if (a.what === "hint" && stage === "pick") return yes({ hint: true });
      if (a.what === "steps" && stage === "do") return yes({ bench: { ...s.bench, steps: true } });
      if (a.what === "frame" && stage === "case") return yes({ frame: true });
      return stay;

    case "grams_shown": {
      if (stage !== "predict" || cur !== "weigh" || !SUB[a.sub].molarMass) return stay;
      const k = pair("weigh", a.sub);
      // Seeing how it's done first is fine, but then it isn't right the first time.
      return yes({ worked: { ...s.worked, [a.sub]: true }, firstGuess: k in s.firstGuess ? s.firstGuess : { ...s.firstGuess, [k]: false } });
    }

    case "check_shown": {
      if (!ALL_CHECKS.some((c) => c.id === a.id)) return stay;
      const was = s.checks[a.id] ?? { tries: 0, pick: "", right: false, shown: false };
      return yes({ checks: { ...s.checks, [a.id]: { ...was, shown: true } } });
    }

    case "check_answered": {
      const check = ALL_CHECKS.find((c) => c.id === a.id);
      const was = s.checks[a.id] ?? { tries: 0, pick: "", right: false, shown: false };
      if (!check || was.right || !check.options.some((o) => o.id === a.pick)) return stay;
      return yes({ checks: { ...s.checks, [a.id]: { ...was, tries: was.tries + 1, pick: a.pick, right: isRight(check, a.pick) } } });
    }

    case "predicted":
      return stage === "predict" && cur ? predicted(s, cur, a.guesses, j) : stay;

    case "test_run":
      if (stage !== "predict" || !cur || !allPredicted(s)) return stay;
      if (!checkRight(s, TEST_CHECKS[cur].before.id)) return no("Answer the quick check first.");
      return yes({ stage: "do", ran: [...s.ran, cur], bench: cleanBench(), benchRun: s.benchRun + 1 });

    case "tool_used": {
      if (stage !== "do" || !cur || !isTool(a.tool)) return stay;
      const r = applyTool(cur, s.bench, j.jar, a.tool);
      return "why" in r ? no(r.why) : yes({ bench: r.bench });
    }

    case "bench_cleaned":
      if (stage !== "do" || !s.bench.log.length) return stay;
      return yes({ bench: cleanBench(s.bench.steps), benchRun: s.benchRun + 1, note: "You have a clean beaker. Doing a test again is free." });

    case "observed":
      if (stage !== "do" || !cur || cur === "weigh" || !s.bench.done) return stay;
      if ((a.v === "y") !== shows(cur, j.jar)) return yes({ msg: { obs: `Look at the bench again. ${saw(cur, j)}` } });
      return yes({ stage: "rule" });

    case "mass_written":
      return stage === "do" && cur === "weigh" ? massWritten(s, a.which, a.text, j) : stay;

    case "ruled_out":
      return stage === "rule" && cur ? ruledOut(s, cur, a.subs, j) : stay;

    case "case_made":
      return stage === "case" ? caseMade(s, a, j) : stay;
  }
}

function predicted(s: State, t: TestId, given: Partial<Record<SubId, Guess>>, j: Jar): { state: State; did: boolean } {
  const left = alive(s);
  const blank = left.filter((x) => {
    if (s.right[pair(t, x)]) return false;
    const g = given[x];
    return !g || (t === "weigh" && !!SUB[x].molarMass && g.v === "y" && !(g.g ?? "").trim());
  });
  if (blank.length) return { state: { ...s, note: `Still to do: ${listed(blank.map((x) => SUB[x].formula))}.` }, did: false };
  const next: State = { ...s, guesses: { ...s.guesses }, right: { ...s.right }, firstGuess: { ...s.firstGuess }, worked: { ...s.worked }, gramMisses: { ...s.gramMisses }, msg: {} };
  for (const x of left) {
    const k = pair(t, x);
    if (next.right[k]) continue;
    const g = given[x]!;
    const makesGas = !!SUB[x].molarMass;
    let wrong = "";
    let unreadable = false;
    if (t !== "weigh") {
      if ((g.v === "y") !== shows(t, x)) wrong = `${TESTS[t].why[x]} Change your choice.`;
    } else if ((g.v === "y") !== makesGas) wrong = TESTS.weigh.why[x];
    else if (makesGas) {
      const v = typedGrams(g.g ?? "");
      unreadable = Number.isNaN(v);
      if (unreadable || !isRightGas(x, j.powderG, v)) {
        wrong = gasMistake(x, j.powderG, v);
        if (!unreadable) {
          next.gramMisses[x] = (next.gramMisses[x] ?? 0) + 1;
          if (next.gramMisses[x]! >= 2) next.worked[x] = true;
        }
      }
    }
    next.guesses[k] = g;
    // Something that can't be read as a number isn't a try.
    if (!(k in next.firstGuess) && !unreadable) next.firstGuess[k] = !wrong;
    if (wrong) next.msg[x] = wrong;
    else next.right[k] = true;
  }
  return { state: next, did: true };
}

function massWritten(s: State, which: MassId, text: string, j: Jar): { state: State; did: boolean } {
  const b = s.bench;
  const say = (why: string, bench = b) => ({ state: { ...s, bench, msg: { [which]: why } }, did: true });
  if (which === "before" ? !b.log.includes("powder") || b.beforeOk : !b.done || (which === "after" ? b.afterOk : !b.afterOk)) return { state: s, did: false };
  const v = typedGrams(text);
  const [A, Z, L] = [massBefore(j), massAfter(j), lostOf(j.jar, j.powderG)];
  const want = { before: A, after: Z, lost: L }[which];
  if (Number.isNaN(v)) return say("Type the number in grams, such as 12.34.");
  if (near(v, want)) {
    if (which === "lost") return { state: { ...s, stage: "rule" }, did: true };
    return { state: { ...s, bench: { ...b, [which === "before" ? "beforeOk" : "afterOk"]: true } }, did: true };
  }
  if (which !== "lost") {
    const rounded = near(v, Math.round(want * 10) / 10) || near(v, Math.round(want));
    return say(rounded ? "Write down every digit the balance shows, with both decimal places." : `That’s not what the balance shows. It reads ${want.toFixed(2)} g.`);
  }
  const bench = { ...b, subtractMisses: b.subtractMisses + 1 };
  if (L > 0 && near(v, -L)) return say("You subtracted the wrong way round. Start with the mass before, because it’s bigger.", bench);
  if (near(v, A) || near(v, Z)) return say("That’s the mass of everything on the balance. You want only what escaped: before minus after.", bench);
  if (near(v, j.powderG)) return say("That’s the mass of the powder you put in. You want what escaped: before minus after.", bench);
  return say(`Subtract: ${A.toFixed(2)} − ${Z.toFixed(2)}.`, bench);
}

function ruledOut(s: State, t: TestId, subs: SubId[], j: Jar): { state: State; did: boolean } {
  if (!checkRight(s, TEST_CHECKS[t].after.id)) return { state: { ...s, note: "Answer the quick check first." }, did: false };
  const left = alive(s);
  const firstRule = { ...s.firstRule };
  const msg: Record<string, string> = {};
  for (const x of left) {
    const fit = fits(t, x, j.jar);
    const right = subs.includes(x) !== fit;
    const k = pair(t, x);
    if (!(k in firstRule)) firstRule[k] = right;
    if (right) continue;
    const it = `It would ${would(t, x, j.powderG)}, and that’s ${fit ? "" : "not "}what you saw.`;
    msg[x] = fit ? `Keep ${SUB[x].formula}. ${it}` : `Rule out ${SUB[x].formula}. ${it}`;
  }
  if (Object.keys(msg).length) return { state: { ...s, firstRule, msg }, did: true };
  const out = { ...s.out };
  for (const x of subs) if (left.includes(x)) out[x] = t;
  const next = { ...s, firstRule, out, cur: null };
  return { state: { ...next, stage: alive(next).length === 1 ? "case" : "pick" }, did: true };
}

function caseMade(s: State, { who, run, by }: { who: SubId; run: SubId; by: TestId }, j: Jar): { state: State; did: boolean } {
  if (!s.ran.includes(by) || run === who) return { state: s, did: false };
  const msg: Record<string, string> = {};
  if (who !== j.jar) msg.who = `Look at your list. Only ${SUB[j.jar].formula} is still possible.`;
  if (run !== j.jar && fits(by, run, j.jar)) {
    const did = s.out[run];
    msg.by = `That test doesn’t separate them. ${SUB[run].formula} would ${would(by, run, j.powderG)} too.${did ? ` You ruled it out with “${TESTS[did].title}.”` : ""}`;
  }
  const proven = !Object.keys(msg).length;
  return { state: { ...s, msg, made: { who, run, by }, proven, misnamed: s.misnamed || who !== j.jar }, did: true };
}

/** The case can be handed in: it holds, and the last quick check is right. */
export const canHandIn = (s: State) => s.stage === "case" && s.proven && checkRight(s, CASE_CHECK.id);

// ---------------------------------------------------------------- the log

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const text = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");
/** The longest typed calculation that's kept. */
export const TYPED_MAX = 80;

/** A logged event as an action, or null if it isn't one (a student can save anything through the database). */
export function actionOf(type: string, d: Record<string, unknown>): Action | null {
  switch (type) {
    case "case_started":
    case "test_unpicked":
    case "test_run":
    case "bench_cleaned":
      return { type };
    case "test_picked":
      return isTest(d.test) ? { type, test: d.test } : null;
    case "help_shown":
      return d.what === "hint" || d.what === "steps" || d.what === "frame" ? { type, what: d.what } : null;
    case "grams_shown":
      return isSub(d.sub) ? { type, sub: d.sub } : null;
    case "check_shown":
      return { type, id: text(d.id, 40) };
    case "check_answered":
      return { type, id: text(d.id, 40), pick: text(d.pick, 40) };
    case "predicted": {
      if (!isObject(d.guesses)) return null;
      const guesses: Partial<Record<SubId, Guess>> = {};
      for (const [k, v] of Object.entries(d.guesses)) if (isSub(k) && isObject(v) && (v.v === "y" || v.v === "n")) guesses[k] = { v: v.v, ...(typeof v.g === "string" ? { g: text(v.g, TYPED_MAX) } : {}) };
      return { type, guesses };
    }
    case "tool_used":
      return isTool(d.tool) ? { type, tool: d.tool } : null;
    case "observed":
      return d.v === "y" || d.v === "n" ? { type, v: d.v } : null;
    case "mass_written":
      return d.which === "before" || d.which === "after" || d.which === "lost" ? { type, which: d.which, text: text(d.text, TYPED_MAX) } : null;
    case "ruled_out":
      return Array.isArray(d.subs) ? { type, subs: d.subs.filter(isSub) } : null;
    case "case_made":
      return isSub(d.who) && isSub(d.run) && isTest(d.by) ? { type, who: d.who, run: d.run, by: d.by } : null;
    default:
      return null;
  }
}
export const eventOf = (a: Action): { type: string; detail: Record<string, unknown> } => {
  const { type, ...detail } = a;
  return { type, detail };
};

/** The whole investigation, from its log. An event that couldn't have happened changes nothing. */
export function replay(events: readonly { type: string; detail: Record<string, unknown> }[], j: Jar): State {
  let s = freshState();
  for (const e of events) {
    const a = actionOf(e.type, e.detail);
    if (a) s = act(s, a, j).state;
  }
  return s;
}
