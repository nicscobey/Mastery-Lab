"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { AIM, HOW_TO, doneText, massAfter, massBefore, toolText, toolsFor } from "@/lib/labs/investigation/bench";
import { SUB, TESTS, g3, gasOf, listed, lostOf, saw, would } from "@/lib/labs/investigation/chem";
import { CASE_CHECK, INTRO_CHECKS, TEST_CHECKS, type QuickCheck as Check } from "@/lib/labs/investigation/checks";
import { BUDGET, PROOF_MAX, SUBSTANCES, TEST_IDS, type Jar, type SubId, type TestId } from "@/lib/labs/investigation/constants";
import { TYPED_MAX, alive, allPredicted, checkRight, introDone, pair, splits, type Action, type Guess, type MassId, type State } from "@/lib/labs/investigation/model";
import type { CaseDraft, Drafts } from "@/lib/labs/investigation/saved";
import { Amount, Choices, JarPicture, LinkButton, Mark, Panel, PanelBody, Say, SubName, WorkedGrams } from "./bits";
import { QuickCheck } from "./quick-check";

// The notebook beside the bench (docs/labs/investigation-lab.md §3): plan,
// predict, do the test, write down what happened, rule out, and make the
// case. It shows the investigation as model.ts says it is, sends what the
// student does (`onAct`), and keeps what's typed but not sent in `drafts`.

export type NotebookProps = {
  state: State;
  jar: Jar;
  drafts: Drafts;
  onDrafts: (d: Partial<Drafts>) => void;
  caseDraft: CaseDraft;
  onCase: (c: Partial<CaseDraft>) => void;
  onAct: (a: Action) => void;
  /** The bench has finished, so there's something to write down. */
  settled: boolean;
  /** This device can't draw the bench, so what happened is written here. */
  noBench: boolean;
  /** The case is made and the proof is long enough: ask to hand it in. */
  onHandIn: () => void;
};

const buttons = "flex flex-wrap items-center gap-3 max-sm:[&>.btn]:w-full";

export function Notebook(p: NotebookProps) {
  const { state: s } = p;
  const box = useRef<HTMLDivElement>(null);
  // A new page of the notebook starts at its top, with the keyboard there too.
  const page = `${s.stage}:${s.cur ?? ""}:${s.ran.length}`;
  const seen = useRef(page);
  useEffect(() => {
    if (seen.current === page) return;
    seen.current = page;
    box.current?.scrollTo({ top: 0 });
    box.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [page]);
  // What's said about the last action is brought into view.
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.querySelector("[data-say]")?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }, [s.msg, s.note]);
  return (
    <div ref={box} className="h-full overflow-y-auto bg-white p-4 max-sm:p-3" data-lab-panel data-testid="notebook" data-stage={s.stage}>
      <div className="mx-auto max-w-2xl space-y-4">
        {s.stage === "intro" && <Intro {...p} />}
        {s.stage === "pick" && <Pick {...p} />}
        {s.stage === "predict" && s.cur && <Predict {...p} test={s.cur} key={s.cur} />}
        {s.stage === "do" && s.cur && <Do {...p} test={s.cur} />}
        {s.stage === "rule" && s.cur && <Rule {...p} test={s.cur} />}
        {s.stage === "case" && <MakeCase {...p} />}
        {s.stage !== "intro" && (
          <>
            <Suspects {...p} />
            <Known {...p} />
          </>
        )}
      </div>
    </div>
  );
}

const Checks = ({ check, state, onAct }: { check: Check } & Pick<NotebookProps, "state" | "onAct">) => (
  <QuickCheck check={check} answer={state.checks[check.id]} onPick={(pick) => onAct({ type: "check_answered", id: check.id, pick })} onHow={() => onAct({ type: "check_shown", id: check.id })} />
);

// ---------------------------------------------------------------- always there

function Suspects({ state: s, jar }: NotebookProps) {
  const left = alive(s).length;
  return (
    <Panel title="What could it be?" aside={<span className="text-sm font-semibold">{left} still possible</span>} testId="suspects">
      <ul className="divide-y divide-slate-200">
        {SUBSTANCES.map((x) => {
          const by = s.out[x];
          return (
            <li key={x} className={`grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-4 px-4 py-2 ${by ? "bg-slate-100" : ""}`} data-testid={`suspect-${x}`} data-out={by}>
              <SubName id={x} struck={!!by} />
              {by ? (
                <span className="flex items-start gap-1.5 text-sm text-slate-700">
                  <Mark kind="wrong" className="mt-0.5" />
                  <span>
                    <strong className="font-semibold text-slate-900">Ruled out.</strong> It would {would(by, x, jar.powderG)}.
                  </span>
                </span>
              ) : (
                <span className="text-sm font-medium text-slate-700">Still possible</span>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Known({ state: s, jar }: NotebookProps) {
  const done = s.stage === "do" ? s.ran.slice(0, -1) : s.ran;
  if (!done.length) return null;
  return (
    <Panel title="What you know">
      <ul className="divide-y divide-slate-200">
        {done.map((t, i) => (
          <li key={t} className="px-4 py-2.5">
            <p className="text-sm text-slate-600">
              Test {i + 1}: {TESTS[t].title.toLowerCase()}
              {t === "weigh" && ` (${jar.powderG.toFixed(2)} g of powder)`}
            </p>
            <p className="text-base font-semibold text-slate-900">{saw(t, jar)}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---------------------------------------------------------------- each step

function Intro(p: NotebookProps) {
  const { state: s, onAct } = p;
  return (
    <>
      <section className="panel flex items-center gap-4 px-4 py-4">
        <JarPicture label="?" />
        <div className="text-base">
          <p>A jar of white powder has lost its label. Until someone knows what it is, nobody can use it or throw it away. The storeroom list says it’s one of six substances.</p>
          <p className="mt-2 font-semibold">Find out what it is, and prove it.</p>
        </div>
      </section>
      <Panel title="The six substances">
        <ul className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-4">
          {SUBSTANCES.map((x) => (
            <li key={x}>
              <SubName id={x} />
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="How it works">
        <PanelBody>
          <ol className="list-decimal space-y-2 pl-5 text-base">
            <li>
              <strong>Plan here, in your notebook.</strong> You can run {BUDGET} of the 6 tests, so choose ones that tell the substances apart. Say what each substance would do before you run a test.
            </li>
            <li>
              <strong>Do the test on the bench.</strong> You decide what to use and in what order.
            </li>
            <li>
              <strong>Write down what you saw,</strong> then rule substances out.
            </li>
            <li>
              <strong>Make your case</strong> when only one is left.
            </li>
          </ol>
          <p className="text-sm text-slate-700">
            You’ll answer quick checks along the way. They aren’t scored, and you can try them again. The reference sheet has the rules and molar masses, and you can open it any time.
          </p>
        </PanelBody>
      </Panel>
      <Panel title="Before you start">
        <PanelBody>
          <Checks check={INTRO_CHECKS[0]} {...p} />
          {checkRight(s, INTRO_CHECKS[0].id) && <Checks check={INTRO_CHECKS[1]} {...p} />}
          {introDone(s) && (
            <div className={buttons}>
              <button type="button" className={primaryButtonClass} onClick={() => onAct({ type: "case_started" })} data-testid="start-case">
                Start investigating
              </button>
            </div>
          )}
        </PanelBody>
      </Panel>
    </>
  );
}

function TestsLeft({ ran }: { ran: number }) {
  const left = Math.max(0, BUDGET - ran);
  return (
    <p className="flex items-center gap-3 text-sm">
      <span className="flex gap-1.5" aria-hidden>
        {Array.from({ length: BUDGET }, (_, i) => (
          <span key={i} className={`inline-block size-3.5 rounded-full border-2 border-navy ${i < ran ? "bg-slate-300" : "bg-white"}`} />
        ))}
      </span>
      <span className="font-semibold">
        {left} {left === 1 ? "test" : "tests"} left
      </span>
    </p>
  );
}

function Pick({ state: s, onAct, noBench }: NotebookProps) {
  const left = alive(s).map((x) => SUB[x].formula);
  const spent = s.ran.length >= BUDGET;
  return (
    <Panel title={spent ? "You can’t be sure yet" : s.ran.length ? "Pick the next test" : "Pick your first test"}>
      <PanelBody>
        {spent ? (
          <Say kind="note">
            You’ve used all {BUDGET} tests, and {listed(left)} {left.length === 2 ? "both" : "all"} fit what you saw. Pick one more test that tells them apart. It costs 1 point.
          </Say>
        ) : (
          <p className="text-base">
            Still possible: <strong>{listed(left, "or")}</strong>. Which test would tell them apart?
          </p>
        )}
        <TestsLeft ran={s.ran.length} />
        <ul className="grid grid-cols-2 gap-2">
          {TEST_IDS.filter((t) => !s.ran.includes(t)).map((t) => (
            <li key={t}>
              <button
                type="button"
                onClick={() => onAct({ type: "test_picked", test: t })}
                className="flex h-full min-h-15 w-full flex-col justify-center rounded-lg border-[1.5px] border-box bg-white px-3 py-2 text-left hover:border-navy"
                data-testid={`pick-${t}`}
              >
                <span className="block text-base font-semibold">{TESTS[t].title}</span>
                <span className="block text-sm text-slate-600">{TESTS[t].does}</span>
              </button>
            </li>
          ))}
        </ul>
        {s.hint ? (
          <Say kind="note" testId="hint">
            <strong>A good test splits the list.</strong> Look at the formulas still on it and ask what only some of them have. Sodium (Na)? Carbonate (CO₃) or bicarbonate (HCO₃)? Ions, or whole molecules? Then pick the test that shows
            it. If two both have carbonate or bicarbonate, only the amount of CO₂ may tell them apart.
          </Say>
        ) : (
          <LinkButton onClick={() => onAct({ type: "help_shown", what: "hint" })} testId="help-choose">
            Help me choose
          </LinkButton>
        )}
        <p className="text-sm text-slate-600">
          {!noBench && "You can also click a tool on the bench to pick its test. "}Picking one doesn’t use it up: you’ll say what each substance would do first.
        </p>
      </PanelBody>
    </Panel>
  );
}

function Predict(p: NotebookProps & { test: TestId }) {
  const { state: s, jar, drafts, onDrafts, onAct, test: t } = p;
  const weigh = t === "weigh";
  const T = TESTS[t];
  const left = alive(s);
  const done = allPredicted(s);
  const ways = splits(s);
  // Changing an answer takes away what was said about the old one.
  const [changed, setChanged] = useState<{ of: State; subs: SubId[] }>({ of: s, subs: [] });
  const stale = (x: SubId) => changed.of === s && changed.subs.includes(x);
  const guess = (x: SubId): Guess | undefined => drafts.guesses[x] ?? s.guesses[pair(t, x)];
  const setGuess = (x: SubId, g: Guess) => {
    setChanged({ of: s, subs: [...(changed.of === s ? changed.subs : []), x] });
    onDrafts({ guesses: { ...drafts.guesses, [x]: g } });
  };
  const send = () => onAct({ type: "predicted", guesses: Object.fromEntries(left.filter((x) => !s.right[pair(t, x)]).flatMap((x) => (guess(x) ? [[x, guess(x)!]] : []))) });
  const before = TEST_CHECKS[t].before;
  return (
    <Panel title={`${T.title}: what would each one do?`} testId="predict">
      <PanelBody>
        <p className="text-base">{weigh ? `You’ll tip ${jar.powderG.toFixed(2)} g of the powder into plenty of hydrochloric acid on a balance. The mass that disappears is the CO₂ that escaped.` : T.how}</p>
        {weigh && <p className="text-sm text-slate-700">For each one that would make CO₂, work out how many grams. You can type a whole calculation, such as 3 ÷ 50 × 20. Molar masses are on the reference sheet.</p>}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!done) send();
          }}
        >
          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {left.map((x) => {
              const g = guess(x);
              const right = s.right[pair(t, x)];
              const grams = weigh && g?.v === "y" && !!SUB[x].molarMass;
              return (
                <fieldset key={x} className="py-3" data-testid={`row-${x}`}>
                  <legend className="text-base">
                    <strong className="font-semibold">{SUB[x].formula}</strong> <span className="text-sm text-slate-600">{SUB[x].name}</span>
                  </legend>
                  <div className="space-y-2">
                    <Choices
                      name={`predict-${x}`}
                      options={[
                        { id: "y", label: T.yes },
                        { id: "n", label: T.no },
                      ]}
                      value={g?.v ?? null}
                      locked={!!right}
                      onPick={(v) => setGuess(x, { ...g, v })}
                      testId={`predict-${x}`}
                    />
                    {grams && (
                      <>
                        <p className="text-sm text-slate-700">{SUB[x].equation}</p>
                        <div className="flex flex-wrap items-center gap-2 text-base">
                          <label htmlFor={`grams-${x}`}>Grams of CO₂ from {jar.powderG.toFixed(2)} g</label>
                          <input
                            id={`grams-${x}`}
                            className="box-input w-44 px-2 text-base font-semibold"
                            autoComplete="off"
                            maxLength={TYPED_MAX}
                            value={g?.g ?? ""}
                            readOnly={!!right}
                            onChange={(e) => setGuess(x, { v: "y", g: e.target.value })}
                            data-testid={`grams-${x}`}
                          />
                          <span>g</span>
                        </div>
                        {!right && !s.worked[x] && <LinkButton onClick={() => onAct({ type: "grams_shown", sub: x })}>Show me how</LinkButton>}
                        {!right && s.worked[x] && <WorkedGrams sub={x} jar={jar} />}
                      </>
                    )}
                    {right ? (
                      <p className="flex items-start gap-1.5 text-sm font-medium text-[#006b30]">
                        <Mark kind="right" className="mt-0.5" />
                        <span>{weigh && SUB[x].molarMass ? `${g3(gasOf(x, jar.powderG))} g of CO₂` : T.why[x]}</span>
                      </p>
                    ) : (
                      s.msg[x] &&
                      !stale(x) && (
                        <Say kind="wrong" alert testId={`why-${x}`}>
                          {s.msg[x]}
                        </Say>
                      )
                    )}
                  </div>
                </fieldset>
              );
            })}
          </div>
          {done ? (
            ways === 1 ? (
              <Say kind="note" testId="splits">
                <strong>All of them would do the same thing,</strong> so this test can’t rule anything out. A different test will tell you more.
              </Say>
            ) : (
              <Say kind="right" testId="splits">
                Right. The substances would do {ways === 2 ? "two" : ways === 3 ? "three" : "four"} different things, so this test will rule something out.
              </Say>
            )
          ) : (
            s.note && (
              <Say kind="note" alert>
                {s.note}
              </Say>
            )
          )}
          {done && <Checks check={before} {...p} />}
          <div className={buttons}>
            {!done ? (
              <button type="submit" className={primaryButtonClass} data-testid="check-predictions">
                Check my predictions
              </button>
            ) : (
              checkRight(s, before.id) && (
                <button type="button" className={ways > 1 ? primaryButtonClass : secondaryButtonClass} onClick={() => onAct({ type: "test_run" })} data-testid="run-test">
                  {ways > 1 ? "Go to the bench" : "Run it anyway"}
                </button>
              )
            )}
            <button type="button" className={done && ways === 1 ? primaryButtonClass : secondaryButtonClass} onClick={() => onAct({ type: "test_unpicked" })} data-testid="unpick">
              Pick a different test
            </button>
          </div>
        </form>
      </PanelBody>
    </Panel>
  );
}

function Do(p: NotebookProps & { test: TestId }) {
  const { state: s, jar, drafts, onDrafts, onAct, settled, noBench, test: t } = p;
  const T = TESTS[t];
  const b = s.bench;
  const weigh = t === "weigh";
  const see = !weigh && b.done && settled;
  // The bench has finished: what to write down comes into view, with the keyboard if it was left nowhere.
  const next = useRef<HTMLDivElement>(null);
  const ready = b.done && settled;
  useEffect(() => {
    if (!ready || !next.current) return;
    next.current.scrollIntoView({ block: "center" });
    if (document.activeElement === document.body) next.current.focus({ preventScroll: true });
  }, [ready]);
  return (
    <Panel title={`Test ${s.ran.length}: ${T.title.toLowerCase()}`} testId="do-test">
      <PanelBody>
        {!b.done && (
          <>
            <p className="text-base">
              You want to <strong>{AIM[t]}</strong>. {!b.log.length && (noBench ? "Use these buttons. You choose the order." : "Click things on the bench, or use these buttons. You choose the order.")}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Things on the bench">
              {toolsFor(t).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => onAct({ type: "tool_used", tool: a })}
                  className="min-h-11 rounded-lg border-[1.5px] border-box bg-white px-3.5 py-1.5 text-base font-semibold text-navy hover:border-navy max-sm:px-2.5"
                  data-testid={`tool-${a}`}
                >
                  {toolText(t, a)}
                </button>
              ))}
            </div>
          </>
        )}
        {s.note && (
          <Say kind="note" alert testId="bench-note">
            {s.note}
          </Say>
        )}
        {b.log.length > 0 && (
          <div>
            <p className="text-sm font-semibold text-slate-700">What you’ve done</p>
            <ol className="mt-1 list-decimal pl-5 text-base" data-testid="bench-log">
              {b.log.map((a) => (
                <li key={a}>{doneText(t, a, jar.powderG)}</li>
              ))}
            </ol>
          </div>
        )}
        <div ref={next} tabIndex={-1} className="space-y-4 outline-none empty:hidden">
          {weigh && b.log.includes("powder") && <Masses {...p} />}
          {b.done && !settled && (
            <p className="text-base font-semibold" role="status">
              {weigh ? "Watch the balance until the number stops changing." : "Watch what happens."}
            </p>
          )}
          {see && (
            <>
              <fieldset>
                <legend className="mb-2 text-base font-semibold">What did you see?</legend>
                <Choices
                  name="observed"
                  options={[
                    { id: "y", label: T.yes },
                    { id: "n", label: T.no },
                  ]}
                  value={drafts.observed}
                  onPick={(v) => onDrafts({ observed: v })}
                  testId="observed"
                />
                {noBench && <p className="mt-2 text-base text-slate-700">Here’s what you’d see on the bench: {saw(t, jar)}</p>}
              </fieldset>
              {s.msg.obs && (
                <Say kind="wrong" alert testId="misread">
                  {s.msg.obs}
                </Say>
              )}
              <div className={buttons}>
                <button type="button" className={primaryButtonClass} disabled={!drafts.observed} onClick={() => drafts.observed && onAct({ type: "observed", v: drafts.observed })} data-testid="write-observed">
                  Write it down
                </button>
                <button type="button" className={secondaryButtonClass} onClick={() => onAct({ type: "bench_cleaned" })} data-testid="again">
                  Do the test again
                </button>
              </div>
            </>
          )}
        </div>
        {b.steps && !b.done && (
          <div className="rounded-lg border border-itemline px-3 py-2 text-base" data-testid="how-to">
            <p className="font-semibold">How to do this test</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              {HOW_TO[t].map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          </div>
        )}
        {!b.done && (
          <div className="flex flex-wrap items-center gap-x-5 empty:hidden">
            {!b.steps && (
              <LinkButton onClick={() => onAct({ type: "help_shown", what: "steps" })} testId="show-steps">
                I’m not sure how to do this test
              </LinkButton>
            )}
            {b.log.length > 0 && (
              <LinkButton onClick={() => onAct({ type: "bench_cleaned" })} testId="clean">
                Start again with a clean beaker
              </LinkButton>
            )}
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}

function Masses({ state: s, jar, drafts, onDrafts, onAct, settled, noBench }: NotebookProps) {
  const b = s.bench;
  const row = (id: MassId, label: string, value: string | null) => {
    const text = value ?? drafts.masses[id];
    return (
      <form
        key={id}
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value === null) onAct({ type: "mass_written", which: id, text });
        }}
      >
        <div className="flex flex-wrap items-center gap-2 text-base">
          <label htmlFor={`mass-${id}`} className="w-42 font-semibold max-sm:w-full">
            {label}
          </label>
          <input
            id={`mass-${id}`}
            className="box-input w-28 px-2 text-base font-semibold tabular-nums"
            autoComplete="off"
            inputMode={id === "lost" ? "text" : "decimal"}
            maxLength={TYPED_MAX}
            value={text}
            readOnly={value !== null}
            onChange={(e) => onDrafts({ masses: { ...drafts.masses, [id]: e.target.value } })}
            data-testid={`mass-${id}`}
          />
          <span>g</span>
          {value !== null ? (
            <Mark kind="right" />
          ) : (
            <button type="submit" className="btn btn-small btn-main" data-testid={`write-${id}`}>
              Write it down
            </button>
          )}
        </div>
        {s.msg[id] && (
          <Say kind="wrong" alert testId={`mass-${id}-why`}>
            {s.msg[id]}
          </Say>
        )}
      </form>
    );
  };
  const before = massBefore(jar).toFixed(2);
  const after = massAfter(jar).toFixed(2);
  return (
    <div className="space-y-3 rounded-lg border-[1.5px] border-box px-3 py-3">
      {noBench && <p className="text-base text-slate-700">The balance reads {b.done ? after : before} g.</p>}
      {row("before", "Mass before", b.beforeOk ? before : null)}
      {b.done && settled && row("after", "Mass after", b.afterOk ? after : null)}
      {b.done && settled && !b.afterOk && <p className="text-sm text-slate-700">The number has stopped changing.</p>}
      {b.afterOk && row("lost", "Mass that escaped", null)}
      {b.afterOk && b.subtractMisses >= 2 && (
        <div className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-base">
          <Amount as="a">{before} g</Amount> before − <Amount as="b">{after} g</Amount> after = <Amount as="c">{lostOf(jar.jar, jar.powderG).toFixed(2)} g</Amount> escaped
        </div>
      )}
    </div>
  );
}

function Rule(p: NotebookProps & { test: TestId }) {
  const { state: s, jar, drafts, onDrafts, onAct, test: t } = p;
  const left = alive(s);
  const after = TEST_CHECKS[t].after;
  const ticked = drafts.subs.filter((x) => left.includes(x));
  const [changed, setChanged] = useState<State | null>(null);
  return (
    <Panel title={`Test ${s.ran.length}: ${TESTS[t].title.toLowerCase()}`} testId="rule-out">
      <PanelBody>
        <p className="text-base">
          You saw: <strong>{saw(t, jar)}</strong>
        </p>
        {t === "weigh" && !!SUB[jar.jar].molarMass && <p className="text-sm text-slate-700">A little CO₂ always stays dissolved in the liquid, so expect slightly less than you calculated.</p>}
        <Checks check={after} {...p} />
        {checkRight(s, after.id) && (
          <>
            <fieldset>
              <legend className="text-base font-semibold">Which ones can you rule out now?</legend>
              <div className="mt-2 space-y-2">
                {left.map((x) => (
                  <div key={x} className="space-y-2">
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border-[1.5px] border-box px-3 py-2 hover:border-navy">
                      <input
                        type="checkbox"
                        checked={ticked.includes(x)}
                        onChange={(e) => {
                          setChanged(s);
                          onDrafts({ subs: e.target.checked ? [...ticked, x] : ticked.filter((y) => y !== x) });
                        }}
                        className="size-4.5 accent-brand-600"
                        data-testid={`rule-${x}`}
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold">{SUB[x].formula}</span>
                        <span className="block text-sm text-slate-600">It would {would(t, x, jar.powderG)}</span>
                      </span>
                    </label>
                    {s.msg[x] && changed !== s && (
                      <Say kind="wrong" alert testId={`rule-${x}-why`}>
                        {s.msg[x]}
                      </Say>
                    )}
                  </div>
                ))}
              </div>
            </fieldset>
            <div className={buttons}>
              <button type="button" className={primaryButtonClass} disabled={!ticked.length} onClick={() => onAct({ type: "ruled_out", subs: ticked })} data-testid="rule-out-ticked">
                Rule out the ones I ticked
              </button>
              <button type="button" className={secondaryButtonClass} disabled={ticked.length > 0} onClick={() => onAct({ type: "ruled_out", subs: [] })} data-testid="rule-out-none">
                None of them
              </button>
            </div>
          </>
        )}
      </PanelBody>
    </Panel>
  );
}

/** Different words: a proof needs a few. */
const wordsIn = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\d.₀-₉]+/gu) ?? []).size;

function MakeCase(p: NotebookProps) {
  const { state: s, jar, caseDraft: c, onCase, onAct, onHandIn } = p;
  const [blanks, setBlanks] = useState<{ who?: boolean; run?: boolean; by?: boolean; proof?: boolean }>({});
  const [nudged, setNudged] = useState(false);
  const [changed, setChanged] = useState<State | null>(null);
  const set = (next: Partial<CaseDraft>) => {
    if (!("proof" in next)) setChanged(s);
    setBlanks({});
    onCase(next);
  };
  // A case that holds, and hasn't been changed since.
  const holds = s.proven && s.made?.who === c.who && s.made.run === c.run && s.made.by === c.by;
  const pressed = useRef(false);
  useEffect(() => {
    if (pressed.current && holds) onHandIn();
    pressed.current = false;
    // Only straight after the button: the answer comes back with the next state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s]);
  const hand = () => {
    const words = wordsIn(c.proof);
    const missing = { who: !c.who, run: !c.run, by: !c.by, proof: words === 0 || (words < 6 && !nudged) };
    if (words > 0 && words < 6) setNudged(true);
    setBlanks(missing);
    if (Object.values(missing).some(Boolean)) return;
    if (holds) return onHandIn();
    if (!c.who || !c.run || !c.by) return;
    pressed.current = true;
    onAct({ type: "case_made", who: c.who, run: c.run, by: c.by });
  };
  const pick = (id: "who" | "run" | "by", label: string, options: [string, string][], blank: string) => (
    <div>
      <label htmlFor={`case-${id}`} className="block text-base font-semibold">
        {label}
      </label>
      <select id={`case-${id}`} value={c[id]} onChange={(e) => set({ [id]: e.target.value, ...(id === "who" && c.run === e.target.value ? { run: "" } : {}) } as Partial<CaseDraft>)} className="box-input mt-2 w-full px-3 text-base" data-testid={`case-${id}`}>
        <option value="">Pick one</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <div className="mt-2 empty:hidden">
        {blanks[id] ? (
          <Say kind="note" alert>
            {blank}
          </Say>
        ) : (
          s.msg[id] &&
          changed !== s && (
            <Say kind="wrong" alert testId={`case-${id}-why`}>
              {s.msg[id]}
            </Say>
          )
        )}
      </div>
    </div>
  );
  const named = (x: SubId): [string, string] => [x, `${SUB[x].formula}, ${SUB[x].name}`];
  return (
    <Panel title="Make your case" testId="make-case">
      <PanelBody>
        <Checks check={CASE_CHECK} {...p} />
        {checkRight(s, CASE_CHECK.id) && (
          <>
            {pick("who", "What is in the jar?", SUBSTANCES.map(named), "Pick what’s in the jar.")}
            {pick("run", "Which other substance was hardest to tell apart from it?", SUBSTANCES.filter((x) => x !== c.who).map(named), "Pick the one that was hardest to rule out.")}
            {pick("by", "Which test ruled that one out?", s.ran.map((t) => [t, `${TESTS[t].title}: ${saw(t, jar)}`]), "Pick the test that ruled it out.")}
            <div>
              <label htmlFor="case-proof" className="block text-base font-semibold">
                Explain how that test proves it
              </label>
              <p id="case-proof-hint" className="mt-1 text-sm text-slate-700">
                Say what the test showed, and what it would have shown if the jar held the other one. Your teacher reads this part, for 2 points.
              </p>
              <textarea id="case-proof" aria-describedby="case-proof-hint" value={c.proof} maxLength={PROOF_MAX} rows={5} onChange={(e) => set({ proof: e.target.value })} className="box-input mt-2 w-full px-3 py-2 text-base" data-testid="case-proof" />
              {c.proof.length > PROOF_MAX - 200 && <p className="text-sm text-slate-700">{PROOF_MAX - c.proof.length} letters left</p>}
              {blanks.proof && (
                <div className="mt-2">
                  <Say kind="note" alert testId="proof-short">
                    Say a little more: what did the test show, and what would the other substance have done?
                  </Say>
                </div>
              )}
              {s.frame ? (
                <p className="mt-2 rounded-lg border border-itemline px-3 py-2 text-base">If it were ______, the test would have shown ______. I saw ______ instead, so it can’t be ______.</p>
              ) : (
                <LinkButton onClick={() => onAct({ type: "help_shown", what: "frame" })} testId="help-start">
                  Help me start
                </LinkButton>
              )}
            </div>
            <div className={buttons}>
              <button type="button" className={primaryButtonClass} onClick={hand} data-testid="hand-in-case">
                Hand in my case
              </button>
            </div>
          </>
        )}
      </PanelBody>
    </Panel>
  );
}
