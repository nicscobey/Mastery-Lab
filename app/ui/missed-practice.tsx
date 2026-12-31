"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { QuestionHelp } from "@/app/ui/help/question-help";
import { Marks } from "@/app/ui/marks";
import { MessageIcon } from "@/app/ui/message";
import { CardBody, Feedback, useCardAnswer, type Shown } from "@/app/ui/practice-card";
import { QuestionSizeButtons, useQuestionSize } from "@/app/ui/question-size";
import { SaltySays } from "@/app/ui/quest";
import { SomeoneElse } from "@/app/ui/someone-else";
import { StudentTools } from "@/app/ui/student-tools/student-tools";
import {
  DONE_WINDOW, lastRight, leftText, nextSkill, pointsWord, practicedText, readySkills, skillsToGo, stillWorth,
  type MissedSkill, type MissedWork,
} from "@/lib/after-score";
import { answerMissedCard, nextMissedCard } from "@/lib/missed-practice-actions";
import { studentTestPath } from "@/lib/paths";
import type { ActionResult } from "@/lib/practice-actions";
import type { SheetId } from "@/lib/reference-sheets/registry";

// "Practice what you missed" (docs/after-score-design.md): one question at a
// time, taking turns between the skills that cost points, until each is
// finished. The question looks and works as in practice (practice-card.tsx).
// Leaving with a question on screen swaps it for another, as in practice, so
// its answer can't be looked up; the database decides everything that counts.

type Phase = "loading" | "card" | "feedback" | "done";
/** What this visit changed, over what the page loaded with. */
type Change = Pick<MissedSkill, "marks" | "finished">;

const OFFLINE: ActionResult<never> = { ok: false, error: "That didn't go through. Check your connection and try again." };

export function MissedPractice({
  me,
  periodTestId,
  title,
  work,
  startWith,
  salty,
  calculator,
  sheetIds,
}: {
  /** Whose page this is. */
  me: string;
  periodTestId: string;
  title: string;
  work: MissedWork;
  /** The skill to begin with. */
  startWith: string | null;
  /** Salty beside the question (the class's Quest look). */
  salty: boolean;
  calculator: "off" | "basic" | "scientific";
  sheetIds: SheetId[];
}) {
  const [changes, setChanges] = useState<Record<string, Change>>({});
  const skills = useMemo(() => work.skills.map((s) => ({ ...s, ...changes[s.id] })), [work.skills, changes]);
  const [phase, setPhase] = useState<Phase>("loading");
  const [shown, setShown] = useState<Shown | null>(null);
  const [skillId, setSkillId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Refused by the check of who is signed in: the question that was asked for, or an answer to the one on screen.
  const [notMine, setNotMine] = useState<{ id: string; swap: boolean } | "answer" | null>(null);
  const [swapped, setSwapped] = useState(false);
  // This answer finished the skill: the points it earned back (0: none).
  const [finishing, setFinishing] = useState<number | null>(null);
  const finishedNow = finishing !== null;
  const [earned, setEarned] = useState(0);
  // Everything's finished and they chose "Practice again": the skills keep taking turns.
  const [again, setAgain] = useState(false);
  const answer = useCardAnswer();
  const { reset: clearAnswer } = answer;
  const areaRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const { size, change: setSize } = useQuestionSize({ area: areaRef, card: cardRef, active: phase === "card" || phase === "feedback" });

  // Only the newest request may change the page (switching away and back asks again).
  const turn = useRef(0);
  const deal = useCallback(
    async (id: string, swap: boolean) => {
      turn.current += 1;
      const mine = turn.current;
      setPending(true);
      setError(null);
      setNotMine(null);
      setSkillId(id);
      const r = await nextMissedCard(periodTestId, id, swap, me).catch(() => OFFLINE);
      if (mine !== turn.current) return;
      setPending(false);
      if (!r.ok && r.someoneElse) return setNotMine({ id, swap });
      if (!r.ok) return setError(r.error);
      clearAnswer();
      setFinishing(null);
      setShown(r.value);
      setPhase("card");
    },
    [periodTestId, me, clearAnswer],
  );

  // Opening the page starts with a new question: the one left on screen last time, if any, counts for nothing.
  const latest = useRef(work.skills);
  useEffect(() => {
    latest.current = work.skills;
  }, [work.skills]);
  useEffect(() => {
    const list = latest.current;
    const allDone = skillsToGo(list).length === 0;
    const asked = readySkills(list).find((s) => s.id === startWith);
    const first = asked ?? nextSkill(list, null, allDone);
    // A turn later, so the page is drawn first.
    const timer = setTimeout(() => {
      setChanges({});
      setShown(null);
      setPhase("loading");
      setSwapped(false);
      setEarned(0);
      setAgain(allDone);
      if (first) void deal(first.id, true);
    }, 0);
    return () => {
      clearTimeout(timer);
      turn.current += 1;
    };
  }, [startWith, deal]);

  // Switching away with a question on screen: it's hidden at once, and a new one comes on return.
  const live = useRef({ phase, skillId, pending });
  useEffect(() => {
    live.current = { phase, skillId, pending };
  }, [phase, skillId, pending]);
  useEffect(() => {
    let left = false;
    const onVisibility = () => {
      const now = live.current;
      if (document.hidden) {
        // An answer on its way counts, so leaving now swaps nothing.
        if (now.phase !== "card" || now.pending) return;
        left = true;
        setShown(null);
        setPhase("loading");
        setPending(true);
      } else if (left && now.skillId) {
        left = false;
        setSwapped(true);
        void deal(now.skillId, true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [deal]);

  // On to "Next question" once the answer is checked.
  useEffect(() => {
    if (phase === "feedback" && !pending) nextRef.current?.focus();
  }, [phase, pending]);
  const onScreen = phase === "card" ? (shown?.itemId ?? null) : null;
  useEffect(() => {
    if (onScreen) window.scrollTo({ top: 0 });
  }, [onScreen]);

  async function check() {
    const card = shown;
    const sent = card && phase === "card" && !pending ? answer.read(card) : null;
    if (!card || !sent) return;
    turn.current += 1;
    const mine = turn.current;
    setPending(true);
    setError(null);
    setNotMine(null);
    const r = await answerMissedCard(card.itemId, {
      choice: sent.choice,
      boxes: sent.boxes,
      blanks: sent.blanks,
      placed: sent.placed,
      plain: sent.reading?.plain,
      unit: sent.reading?.unit,
    }, me).catch(() => OFFLINE);
    if (mine !== turn.current) return;
    setPending(false);
    if (!r.ok && r.someoneElse) return setNotMine("answer");
    if (!r.ok) return setError(r.error);
    const { feedback, marks, finished, earnedNow } = r.value;
    setSwapped(false);
    setChanges((c) => ({ ...c, [card.objectiveId]: { marks, finished } }));
    setEarned((n) => n + earnedNow);
    setFinishing(r.value.finishedNow ? earnedNow : null);
    setShown({
      ...card,
      feedback,
      selected: sent.choice ?? undefined,
      ticked: sent.boxes ?? undefined,
      filled: sent.blanks ?? undefined,
      given: sent.placed ?? undefined,
      typed: sent.reading ?? undefined,
    });
    setPhase("feedback");
  }

  const following = nextSkill(skills, skillId, again);
  function next() {
    if (following) return void deal(following.id, false);
    setShown(null);
    setPhase("done");
  }
  function startAgain() {
    setAgain(true);
    const first = nextSkill(skills, null, true);
    if (first) {
      setPhase("loading");
      void deal(first.id, false);
    }
  }

  const page = studentTestPath(periodTestId);
  const current = skills.find((s) => s.id === skillId) ?? null;
  const ready = readySkills(skills);
  const left = stillWorth(skills);
  const canEarn = work.share > 0 && work.open;
  const feedback = shown?.feedback;
  const line = !feedback
    ? null
    : finishedNow
      ? "That's this skill done. Great work!"
      : feedback.isCorrect
        ? "Nice work. You've got this."
        : feedback.explanation
          ? "Not quite. The explanation below shows the way."
          : "Not quite. Look at the right answer. You'll get another one like it.";
  const mood = !feedback ? "focused" : finishedNow ? "excited" : feedback.isCorrect ? "happy" : "thinking";
  const errorBox = notMine === "answer" ? (
    <SomeoneElse so="your answer wasn’t checked" then="press Try again" mine="page" own={page} onTryAgain={() => void check()} />
  ) : notMine ? (
    <SomeoneElse so="there’s no new question" then="press Try again" mine="page" own={page} onTryAgain={() => void deal(notMine.id, notMine.swap)} />
  ) : error && (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );

  return (
    // Copying is blocked here too, as in practice.
    <div
      ref={areaRef}
      className="select-none"
      data-focus-page
      data-testid="missed-practice"
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <header className="page-top focus-bar mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 sideways:py-1">
        <div className="min-w-0 flex-1 basis-44">
          <Link href={page} className="inline-flex min-h-8 max-w-full items-center text-sm font-semibold">
            <span className="truncate">&larr; {title}</span>
          </Link>
          <h1 className="truncate text-sm font-normal" data-testid="missed-bar-note">
            <span className="max-sm:sr-only">Practice what you missed · </span>
            {earned > 0
              ? `${pointsWord(earned)} earned back so far`
              : canEarn && left > 0
                ? `Earn back up to ${pointsWord(left)}`
                : work.back > 0
                  ? "Your points back are saved"
                  : "Doesn’t change your grade"}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StudentTools item={`missed:${periodTestId}`} sheetIds={sheetIds} calculator={calculator} container={areaRef} />
          <QuestionHelp
            work={{ kind: "missed", id: periodTestId }}
            what="practice"
            title={title}
            questions={(phase === "card" || phase === "feedback") && shown ? [{ id: shown.itemId, number: null }] : []}
            container={areaRef}
          />
          {(phase === "card" || phase === "feedback") && <QuestionSizeButtons size={size} onChange={setSize} />}
          <Link href={page} className={primaryButtonClass} data-testid="end-missed">
            End session
          </Link>
        </div>
      </header>

      {phase !== "done" && ready.length > 1 && (
        <ul className="mb-4 grid gap-x-6 gap-y-1 text-sm max-sm:hidden sm:grid-cols-3" aria-label={`Your ${ready.length} skills`} data-testid="missed-chips">
          {ready.map((s) => (
            <li key={s.id} aria-current={s.id === skillId ? "true" : undefined} className="flex items-baseline justify-between gap-3 border-b border-itemline py-1.5">
              <span className={`min-w-0 text-slate-900 ${s.id === skillId ? "font-bold" : ""}`}>{s.title}</span>
              <span className={`shrink-0 font-semibold ${s.finished ? "text-accent-700" : "text-slate-600"}`}>{leftText(s)}</span>
            </li>
          ))}
        </ul>
      )}

      {swapped && phase === "card" && (
        <p role="status" className="mb-4 rounded-lg bg-slate-100 px-4 py-2.5 text-sm text-slate-800" data-testid="swapped-notice">
          You switched away, so here&rsquo;s a new question. The last one doesn&rsquo;t count for or against you.
        </p>
      )}

      {phase === "loading" && (
        <div className="panel p-6" data-testid="missed-loading">
          {errorBox ? (
            <div className="space-y-4">
              {errorBox}
              {!notMine && (
                <button type="button" onClick={() => skillId && void deal(skillId, false)} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
                  Try again
                </button>
              )}
            </div>
          ) : (
            <p role="status" className="text-sm text-slate-700">
              Getting you a new question…
            </p>
          )}
        </div>
      )}

      {(phase === "card" || phase === "feedback") && shown && current && (
        <div className="flex items-start gap-6">
          {salty && (
            <div className="sticky top-0 w-56 shrink-0 p-1 max-lg:hidden">
              <SaltySays layout="column" mood={mood} line={line} />
            </div>
          )}
          <div ref={cardRef} className="min-w-0 flex-1" style={{ zoom: size, "--question-size": size } as React.CSSProperties} data-question-card data-testid="question-card">
            <section className="panel overflow-hidden" aria-label="Question">
              <div className="border-b-2 border-greenline bg-gray px-5 py-3 sideways:px-4 sideways:py-2">
                <h2 className="text-base font-bold text-navy" data-testid="missed-skill">
                  {current.title}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Marks marks={current.marks} of={DONE_WINDOW} />
                  <p className={`text-sm font-semibold ${current.finished ? "text-accent-700" : "text-navy"}`} data-testid="missed-goal">
                    {current.marks.length > 0 && `${lastRight(current.marks)} · `}
                    {leftText(current)}
                  </p>
                </div>
              </div>
              <div className={`p-5 sideways:p-3 ${shown.answerType === "choice" || shown.answerType === "choices" || shown.answerType === "number" ? "practice-sides" : ""}`}>
                <CardBody shown={shown} answer={answer} done={phase === "feedback"} pending={pending} onEnter={phase === "card" ? () => void check() : undefined} />
                {phase === "card" ? (
                  <div className="side-button mt-5 space-y-3">
                    {errorBox}
                    <button
                      type="button"
                      onClick={() => void check()}
                      disabled={!answer.read(shown) || pending}
                      aria-busy={pending}
                      className={primaryButtonClass}
                      data-testid="check-answer"
                    >
                      {pending ? "Checking…" : "Check answer"}
                    </button>
                  </div>
                ) : (
                  feedback && (
                    <>
                      <Feedback
                        feedback={feedback}
                        choices={shown.choices}
                        answerType={shown.answerType}
                        objectiveTitle={current.title}
                        overallPct={null}
                        reached={false}
                        salty={
                          <>
                            {finishedNow && (
                              <p className="message message-good items-center font-semibold text-accent-700" data-testid="missed-finished">
                                <MessageIcon kind="good" />
                                <span>
                                  You finished this skill
                                  {finishing ? `, and earned back ${pointsWord(finishing)}.` : "."}
                                </span>
                              </p>
                            )}
                            {salty && (
                              <div className="lg:hidden">
                                <SaltySays mood={mood} line={line} testId="salty-says-under" />
                              </div>
                            )}
                          </>
                        }
                      />
                      <div className="side-button mt-5 space-y-3">
                        <button ref={nextRef} type="button" onClick={next} disabled={pending} aria-busy={pending} className={primaryButtonClass} data-testid="next-missed">
                          {pending ? "Loading…" : following ? "Next question" : "See how you did"}
                        </button>
                        {errorBox}
                      </div>
                    </>
                  )
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {phase === "done" && (
        <section className="panel mx-auto max-w-3xl overflow-hidden" data-testid="missed-done">
          <header className="bar px-4 py-2">
            <h2 className="text-lg font-bold">{practicedText(ready.length)}</h2>
          </header>
          <div className="space-y-4 px-4 py-4">
            {salty && <SaltySays mood="excited" line="You went back to what was hard and got it. That's how it sticks." />}
            <ul className="divide-y divide-slate-200 border-y border-itemline">
              {ready.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                  <span className="font-semibold text-slate-900">{s.title}</span>
                  <span className="flex items-center gap-3 text-sm text-slate-600">
                    <Marks marks={s.marks} of={DONE_WINDOW} />
                    {lastRight(s.marks)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-sm text-slate-700">
              {earned > 0 ? `You earned back ${pointsWord(earned)}.` : work.back > 0 ? "" : "Your score stays the same."} These answers count toward your levels in My skills.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href={page} className={primaryButtonClass}>
                Back to {title}
              </Link>
              <button type="button" onClick={startAgain} className={secondaryButtonClass}>
                Practice again
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
