"use client";

import { MessageIcon } from "@/app/ui/message";
import { PageTop } from "@/app/ui/page-top";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Card as Panel } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { GoalReached, NextGoal } from "@/app/ui/next-goal";
import { useInBrowser } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import { QuestionSizeButtons, useQuestionSize } from "@/app/ui/question-size";
import { PassageView } from "@/app/ui/passage-view";
import { QuestionText } from "@/app/ui/question-text";
import { GuidedTour } from "@/app/ui/guided-tour";
import { PeriodRace } from "@/app/ui/period-race";
import { HowStars, MissionHeader, PlainLookSwitch, QuestResults, QuestStart, SaltySays, StarAwardLine, StarChip, StarsSummary } from "@/app/ui/quest";
import { StudentTools } from "@/app/ui/student-tools/student-tools";
import { STUDENT_PRACTICE_TOUR, STUDENT_PRACTICE_TOUR_OPEN } from "@/app/ui/tutorial-steps";
import { createEmbedFocus } from "@/lib/embed-focus";
import { createFullscreenGrace } from "@/lib/fullscreen-grace";
import { MASTERY_RULE } from "@/lib/mastery-rule";
import type { AttemptItem, AttemptView } from "@/lib/practice";
import { NEEDS_FULL_SCREEN, SWAP_RULE, swappedText } from "@/lib/practice-page";
import { afterAward, goalLine, reactionLine, reactionMood, resultsLine, resultsMood, type StarsInfo } from "@/lib/quest";
import { goalText, meetsRule, moreRightNeeded } from "@/lib/student-pages";
import {
  finishAttempt,
  getMyStars,
  nextCard,
  startPractice,
  submitAnswer,
  submitBlanksAnswer,
  submitChoicesAnswer,
  submitGivenAnswer,
  submitNumberAnswer,
  type AnswerFeedback,
  type Card,
} from "@/lib/practice-actions";
import { EMPTY_ANSWER, NumberAnswerInput, readAnswer, type TypedAnswer } from "@/app/ui/number-answer-input";
import { PickedFeedback } from "@/app/ui/picked-feedback";
import { hintFor, shownAnswerText, showNumber, type Reading } from "@/lib/number-answer";
import { CHOICE_LETTERS } from "@/lib/choice-letters";
import { BlanksText } from "@/app/ui/blanks-text";
import { PlacedAnswer } from "@/app/ui/placed-answer";
import { isPlaced, leftToPlace, marksLine, type PlacedGiven } from "@/lib/placed-answers";
import { blanksLine } from "@/lib/blanks-answer";
import { answersLine, notQuiteLine, rightLetters, SELECT_ALL, tickCounts } from "@/lib/choices-answer";

// One practice session: a continuous loop of cards dealt by the server.
// Integrity rules (docs/practice-integrity-design.md §4.5–4.8): where the
// teacher requires full screen, leaving while a card is on screen voids it and
// tells them. Where they don't (the default), it runs on any device, and
// switching away only swaps the question for another. Either way copying is
// blocked and injected page elements are reported. Everything here is a deterrent: the
// server decides what counts.

const LETTERS = CHOICE_LETTERS;

type Phase =
  | "loading"
  | "device" // needs full screen, and can't
  | "gate" // before the first card, or (full screen required) back into full screen
  | "card" // card on screen, unanswered
  | "feedback" // answered; feedback on screen
  | "voided" // left while a card was on screen
  | "idle" // session closed after 30 minutes without activity
  | "summary" // ended
  | "closed"; // assignment not open for practice

type Shown = Card & {
  feedback?: AnswerFeedback;
  selected?: string;
  /** All that apply: the boxes ticked, as sent. */
  ticked?: string[];
  /** Fill in the blanks: what was in each blank, as sent. */
  filled?: string[];
  /** Matching, order, sort, click the picture: what was placed, as sent. */
  given?: PlacedGiven;
  /** A number answer as sent (plain form and unit). */
  typed?: Reading;
  /** This answer made the skill proficient. */
  reached?: boolean;
  /** Right on a question answered wrong earlier in this sitting (the Quest look's comeback line). */
  comeback?: boolean;
};

/** Fill in the blanks: every blank has something in it (a dropdown chosen). */
function blanksFilled(card: { blanks?: unknown[] | null }, fills: string[]) {
  const n = card.blanks?.length ?? 0;
  return n > 0 && Array.from({ length: n }, (_, i) => (fills[i] ?? "").trim() !== "").every(Boolean);
}

function formatSeconds(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

function speedText(f: AnswerFeedback) {
  if (f.responseMs === null) return null;
  const base = `Answered in ${formatSeconds(f.responseMs)}`;
  if (f.previousResponseMs === null) return `${base}.`;
  const diff = f.previousResponseMs - f.responseMs;
  if (Math.abs(diff) < 1000) return `${base}, about the same as last time.`;
  return `${base}, ${formatSeconds(Math.abs(diff))} ${diff > 0 ? "faster" : "slower"} than last time.`;
}

function sendEvent(
  attemptId: string,
  kind: string,
  itemId: string | null,
  detail: Record<string, unknown> = {},
  keepalive = false,
): Promise<{ voided?: boolean } | null> {
  return fetch("/api/practice-events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ attemptId, kind, itemId, detail }),
    keepalive,
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}

export function AttemptRunner({ attempt, showTour = false }: { attempt: AttemptView; showTour?: boolean }) {
  const inBrowser = useInBrowser();
  const titleFor = new Map(attempt.objectives.map((o) => [o.id, o.title]));
  const startCard = attempt.items.find((i) => i.itemId === attempt.currentItemId);

  const [storedPhase, setPhase] = useState<Phase>(() =>
    attempt.status !== "in_progress" ? "summary" : attempt.readOnly ? "closed" : "loading",
  );
  const [shown, setShown] = useState<Shown | null>(() =>
    startCard && startCard.prompt
      ? {
          itemId: startCard.itemId,
          objectiveId: startCard.objectiveId,
          prompt: startCard.prompt,
          choices: startCard.choices,
          answerType: startCard.answerType,
          asksUnit: startCard.asksUnit,
          pictures: startCard.pictures,
          passage: startCard.passage,
          // Fill in the blanks draws its blanks in the rich text.
          ...(startCard.answerType === "blanks" ? { promptHtml: startCard.promptHtml, blanks: startCard.blanks } : {}),
          ...(startCard.ask ? { ask: startCard.ask } : {}),
        }
      : null,
  );
  const [history, setHistory] = useState<AttemptItem[]>(() =>
    attempt.items.filter((i) => i.itemId !== attempt.currentItemId),
  );
  const [counts, setCounts] = useState({
    answered: attempt.answeredCount,
    correct: attempt.correctCount,
    voided: attempt.voidedCount,
  });
  const [overallPct, setOverallPct] = useState<number | null>(null);
  // Each skill's newest answers, for the next-goal meter (docs/game-mode-design.md).
  const [marks, setMarks] = useState<Record<string, boolean[] | null>>(attempt.marks ?? {});
  const [selected, setSelected] = useState<string | null>(null);
  // All that apply: the ticked boxes, in the order shown.
  const [ticked, setTicked] = useState<string[]>([]);
  // Fill in the blanks: what's in each blank.
  const [fills, setFills] = useState<string[]>([]);
  // Matching, order, sort, click the picture: what's placed so far.
  const [given, setGiven] = useState<PlacedGiven | null>(null);
  // A number question's boxes (docs/number-and-picture-questions-design.md).
  const [typed, setTyped] = useState<TypedAnswer>(EMPTY_ANSWER);
  const [error, setError] = useState<string | null>(null);
  // The Quest look (docs/game-mode-design.md, GQ1): the class's switch, unless
  // the student chose the plain look. If it couldn't be read, the page is plain.
  const [plain, setPlain] = useState(attempt.quest?.plain ?? false);
  const quest = Boolean(attempt.quest?.classOn) && !plain;
  // Each sitting opens on the start screen; after Start run, the plain gate
  // asks to go back to full screen as before.
  const [started, setStarted] = useState(false);
  // Skills that reached Proficient in this sitting, for the results screen.
  const [reachedRun, setReachedRun] = useState<string[]>([]);
  // Stars (GS1): the server decides them with each answer; this only keeps
  // the page's count in step. Null when stars are off or couldn't be read.
  const [starInfo, setStarInfo] = useState<StarsInfo | null>(attempt.quest?.stars ?? null);
  const showStars = quest && starInfo !== null;
  const [pending, startTransition] = useTransition();
  const nextRef = useRef<HTMLButtonElement>(null);
  // Only the practice area goes full screen, not the whole page. With the
  // whole page full screen, a Mac could keep laying the page out for the
  // smaller window (the sidebar stopping short, the question scrolled up
  // with its top cut off). The area fills the screen and scrolls on its own,
  // with no sidebar.
  const areaRef = useRef<HTMLDivElement>(null);
  // The question's card, drawn at the size the student picked.
  const cardRef = useRef<HTMLDivElement>(null);
  // Salty's column beside the question; 0 when there's no room for one.
  const [saltyWidth, setSaltyWidth] = useState(0);
  // The teacher requires full screen. If not, leaving only swaps the question.
  const strict = attempt.fullScreen;
  // Back after switching away: the question on screen is a new one.
  const [swapped, setSwapped] = useState(false);
  const swapSent = useRef<Promise<unknown> | null>(null);
  // An answer on its way counts, so leaving now swaps nothing.
  const answering = useRef(false);
  const fullscreenTarget = () => areaRef.current ?? document.documentElement;

  // Until the first action, the screen depends on the device (browser only).
  const phase: Phase =
    storedPhase === "loading" && inBrowser ? (!strict || document.fullscreenEnabled ? "gate" : "device") : storedPhase;

  // Live values for event listeners.
  const phaseRef = useRef(phase);
  const shownRef = useRef(shown);
  const awayRef = useRef(false);
  const panelOpenRef = useRef(false);
  // Left full screen with the reference panel open: 5 seconds to come back (§4.5).
  const [grace, setGrace] = useState(false);
  const copyLogged = useRef(new Set<string>());
  useEffect(() => {
    phaseRef.current = phase;
    shownRef.current = shown;
  }, [phase, shown]);

  const fullscreen = () => typeof document !== "undefined" && Boolean(document.fullscreenElement);

  // Log once when the device can't go full screen.
  useEffect(() => {
    if (phase === "device") {
      void sendEvent(attempt.attemptId, "fullscreen_unavailable", null, { userAgent: navigator.userAgent.slice(0, 200) });
    }
  }, [phase, attempt.attemptId]);

  const deal = useCallback(() => {
    setError(null);
    startTransition(async () => {
      const r = await nextCard(attempt.attemptId);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      if ("sessionEnded" in r.value) {
        setShown(null);
        setPhase("idle");
        return;
      }
      setSelected(null);
      setTicked([]);
      setFills([]);
      setGiven(null);
      setTyped(EMPTY_ANSWER);
      setShown(r.value);
      setPhase(!strict || fullscreen() ? "card" : "gate");
    });
  }, [attempt.attemptId, strict]);

  // Leaving: void the card on screen, or just log it.
  const depart = useCallback(
    (reason: "tab_hidden" | "window_blur" | "fullscreen_exit" | "page_left", keepalive = false) => {
      if (awayRef.current && reason !== "page_left") return;
      awayRef.current = true;
      const current = shownRef.current;
      if (!strict && answering.current) return;
      if (phaseRef.current === "card" && current) {
        // Hide the card at once; the server records the void.
        setHistory((h) => [
          ...h,
          {
            itemId: current.itemId,
            position: 0,
            objectiveId: current.objectiveId,
            prompt: null,
            choices: [],
            answerType: "choice" as const,
            asksUnit: false,
            answered: false,
            voided: true,
          },
        ]);
        setCounts((c) => ({ ...c, voided: c.voided + 1 }));
        setShown(null);
        phaseRef.current = "voided";
        setPhase("voided");
        swapSent.current = sendEvent(attempt.attemptId, "left", current.itemId, { reason }, keepalive);
      } else if (phaseRef.current !== "summary" && phaseRef.current !== "closed") {
        void sendEvent(attempt.attemptId, "left", null, { reason }, keepalive);
      }
    },
    [attempt.attemptId, strict],
  );

  const comeBack = useCallback(() => {
    if (!awayRef.current) return;
    awayRef.current = false;
    if (phaseRef.current !== "summary") void sendEvent(attempt.attemptId, "returned", null);
    // Full screen not required: straight on to a new question, once the
    // server knows the last one is gone.
    if (!strict && phaseRef.current === "voided") {
      setSwapped(true);
      void Promise.resolve(swapSent.current).then(deal);
    }
  }, [attempt.attemptId, strict, deal]);

  // Departure detection.
  const watching = phase === "gate" || phase === "card" || phase === "feedback" || phase === "voided";
  const { size, change: setSize } = useQuestionSize({ area: areaRef, card: cardRef, active: phase === "card" || phase === "feedback" });
  // Room for Salty beside the question? Measured, not guessed from the
  // screen's width: the calculator and reference sheets can take a side of it.
  useEffect(() => {
    const area = areaRef.current;
    if (!watching || !area) return;
    const observer = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      setSaltyWidth(w >= 1000 ? 240 : w >= 860 ? 192 : w >= 700 ? 152 : 0);
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [watching]);
  useEffect(() => {
    if (!watching) return;
    if (!strict) {
      // Only a hidden tab (or a locked phone) and a closed page swap the question.
      const onVisibility = () => (document.hidden ? depart("tab_hidden") : comeBack());
      const onPageHide = () => depart("page_left", true);
      // Back from the browser's page cache: visible again without a change event.
      const onPageShow = () => {
        if (!document.hidden) comeBack();
      };
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("pagehide", onPageHide);
      window.addEventListener("pageshow", onPageShow);
      return () => {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("pagehide", onPageHide);
        window.removeEventListener("pageshow", onPageShow);
      };
    }
    // The one exception to voiding on leaving full screen: the reference panel
    // was open and the student is back within 5 seconds with nothing else in
    // between. Logged, not voided. Anything else voids as usual.
    const fullscreenGrace = createFullscreenGrace({
      onStart: () => setGrace(true),
      onExcused: (awayMs) => {
        setGrace(false);
        void sendEvent(attempt.attemptId, "left", null, {
          reason: "fullscreen_exit",
          reference_panel: true,
          excused: true,
          away_ms: Math.round(awayMs),
        });
      },
      onVoid: (cause) => {
        setGrace(false);
        if (cause === "page_left") depart("page_left", true);
        else depart("fullscreen_exit");
      },
    });
    const onVisibility = () =>
      document.hidden ? fullscreenGrace.disturbed("tab_hidden") || depart("tab_hidden") : comeBack();
    const embedFocus = createEmbedFocus({
      onLeave: () => void (fullscreenGrace.disturbed("window_blur") || depart("window_blur")),
      onBack: comeBack,
    });
    const onBlur = embedFocus.blurred;
    const onFocus = () => {
      embedFocus.focused();
      comeBack();
    };
    const onFullscreen = () => {
      if (document.fullscreenElement) {
        if (!fullscreenGrace.returned()) comeBack();
      } else if (!(phaseRef.current === "card" && shownRef.current && fullscreenGrace.exit(panelOpenRef.current))) {
        depart("fullscreen_exit");
      }
    };
    const onPageHide = () => fullscreenGrace.disturbed("page_left") || depart("page_left", true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("pagehide", onPageHide);
      fullscreenGrace.dispose();
      embedFocus.dispose();
      setGrace(false);
    };
  }, [watching, depart, comeBack, strict, attempt.attemptId]);

  // Possible extension activity: elements the app didn't render.
  useEffect(() => {
    if (!watching) return;
    const known = new Set(Array.from(document.body.children));
    const ignore = new Set(["SCRIPT", "STYLE", "LINK", "NEXT-ROUTE-ANNOUNCER", "NEXTJS-PORTAL", "TEMPLATE"]);
    let reported = false;
    const observer = new MutationObserver((mutations) => {
      if (reported) return;
      const tags: string[] = [];
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (!(node instanceof Element) || ignore.has(node.tagName)) continue;
          const topLevel = node.parentElement === document.body || node.parentElement === document.documentElement;
          if ((topLevel && !known.has(node)) || node.tagName === "IFRAME" || node.tagName.includes("-")) {
            tags.push(node.tagName.toLowerCase());
          }
        }
      }
      if (tags.length > 0) {
        reported = true;
        void sendEvent(attempt.attemptId, "page_modified", null, { tags: [...new Set(tags)].slice(0, 5) });
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [watching, attempt.attemptId]);

  // Move keyboard focus to "Next card" once feedback appears (after the
  // answer is saved: the button is disabled until then, and a disabled
  // button can't take focus).
  useEffect(() => {
    if (phase === "feedback" && !pending) nextRef.current?.focus();
  }, [phase, pending]);

  // Each new card starts at the top, with its skill name and the session
  // tally on screen (a safeguard: the area usually scrolls back up by itself
  // when the old card goes away).
  const cardOnScreen = phase === "card" ? (shown?.itemId ?? null) : null;
  useEffect(() => {
    if (!cardOnScreen) return;
    areaRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [cardOnScreen]);

  async function enterFullscreen() {
    setError(null);
    setSwapped(false);
    // Already full screen (e.g. on a Mac the window stayed full screen while
    // the student switched desktops): asking again fails, so just continue.
    if (strict && !document.fullscreenElement) {
      try {
        await fullscreenTarget().requestFullscreen();
      } catch {
        setError("Your browser didn't allow full screen. Try again, or use a different browser.");
        return;
      }
    }
    awayRef.current = false;
    setStarted(true);
    // Always ask the server: the card this page loaded with may have been
    // voided as the previous page closed (pagehide), and next_card returns
    // the current card or deals a new one.
    setShown(null);
    deal();
  }

  function check() {
    const card = shown;
    if (!card) return;
    const multi = card.answerType === "choices";
    const choice = card.answerType === "choice" ? selected : null;
    const reading = card.answerType === "number" ? readAnswer(typed, card.asksUnit) : null;
    // The boxes in the order shown (what the student sees is what is sent).
    const boxes = multi ? card.choices.flatMap((c) => (ticked.includes(c.id) ? [c.id] : [])) : null;
    // Fill in the blanks: one text per blank, in order.
    const blanks = card.answerType === "blanks" ? (card.blanks ?? []).map((_, i) => fills[i] ?? "") : null;
    const placed = isPlaced(card.answerType) && card.ask && given && leftToPlace(card.answerType, card.ask, given) === 0 ? given : null;
    if (isPlaced(card.answerType)) {
      if (!placed) return;
    } else if (blanks) {
      if (!blanksFilled(card, fills)) return;
    } else if (card.answerType === "number" ? !reading : multi ? !boxes?.length : !choice) {
      // Nothing chosen, or a number that can't be read: never sent, never counted.
      return;
    }
    setError(null);
    answering.current = true;
    startTransition(async () => {
      const result = placed
        ? await submitGivenAnswer(attempt.assignmentId, card.itemId, placed)
        : blanks
        ? await submitBlanksAnswer(attempt.assignmentId, card.itemId, blanks)
        : reading
        ? await submitNumberAnswer(attempt.assignmentId, card.itemId, reading.plain, reading.unit)
        : boxes
          ? await submitChoicesAnswer(attempt.assignmentId, card.itemId, boxes)
          : await submitAnswer(attempt.assignmentId, card.itemId, choice!);
      answering.current = false;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const f = result.value;
      const before = marks[card.objectiveId];
      const reached = Boolean(f.objective?.mastered && before && !meetsRule(before, before.length));
      const comeback =
        f.isCorrect &&
        (f.stars?.reasons.some((r) => r.kind === "comeback") ||
          history.some((h) => h.answered && !h.voided && h.isCorrect === false && h.objectiveId === card.objectiveId && h.prompt === card.prompt));
      if (f.stars) {
        const award = f.stars;
        setStarInfo((s) => (s ? afterAward(s, award) : s));
      }
      setShown({ ...card, feedback: f, selected: choice ?? undefined, ticked: boxes ?? undefined, filled: blanks ?? undefined, given: placed ?? undefined, typed: reading ?? undefined, reached, comeback });
      if (reached) {
        const skill = titleFor.get(card.objectiveId) ?? "This skill";
        setReachedRun((r) => (r.includes(skill) ? r : [...r, skill]));
      }
      setMarks((m) => ({ ...m, [card.objectiveId]: f.marks }));
      setHistory((h) => [
        ...h,
        {
          itemId: card.itemId,
          position: 0,
          objectiveId: card.objectiveId,
          prompt: card.prompt,
          choices: card.choices,
          answerType: card.answerType,
          asksUnit: card.asksUnit,
          answered: true,
          voided: false,
          selectedChoiceId: choice ?? undefined,
          isCorrect: f.isCorrect,
          correctChoiceId: f.correctChoiceId ?? undefined,
          selectedChoiceIds: boxes,
          correctChoiceIds: f.choices?.correctChoiceIds ?? null,
          promptHtml: card.promptHtml,
          blanks: card.blanks ?? null,
          blankAnswers: blanks,
          blankResults: f.blanks?.results ?? null,
          blanksShown: f.blanks?.shown ?? null,
          ask: card.ask ?? null,
          given: placed,
          placed: f.placed ?? null,
          typedAnswer: reading?.plain ?? null,
          typedUnit: reading?.unit ?? null,
          offPart: f.offPart,
          numberAnswer: f.numberAnswer,
          choiceFeedback: f.choiceFeedback ?? null,
          explanation: f.explanation,
          explanationHtml: f.explanationHtml ?? null,
          responseMs: f.responseMs,
          pictures: { ...card.pictures, ...f.explanationPictures },
          passage: card.passage,
        },
      ]);
      setCounts((c) => ({ ...c, answered: c.answered + 1, correct: c.correct + (f.isCorrect ? 1 : 0) }));
      setOverallPct(f.currentPct);
      setPhase("feedback");
    });
  }

  function next() {
    setShown(null);
    setSwapped(false);
    if (strict && !fullscreen()) {
      setPhase("gate");
      return;
    }
    deal();
  }

  function endSession() {
    setError(null);
    startTransition(async () => {
      const r = await finishAttempt(attempt.attemptId, attempt.assignmentId);
      if (r.error) {
        setError(r.error);
        return;
      }
      phaseRef.current = "summary";
      if (r.counts) setCounts(r.counts);
      // The run's and week's stars, fresh from the server; the page's own
      // count stands if this can't be read.
      if (starInfo) {
        const fresh = await getMyStars(attempt.assignmentId, attempt.attemptId);
        if (fresh) setStarInfo(fresh);
      }
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      setShown(null);
      setPhase("summary");
    });
  }

  function practiceAgain() {
    setError(null);
    startTransition(async () => {
      const r = await startPractice(attempt.assignmentId);
      if (r?.error) setError(r.error);
    });
  }

  // Block copying on the practice page (logged once per action per card).
  const BLOCKED: Record<string, string> = { copy: "copy", cut: "cut", contextmenu: "context_menu", dragstart: "drag" };
  function handleBlocked(e: React.SyntheticEvent) {
    e.preventDefault();
    const action = BLOCKED[e.type] ?? e.type;
    // A long press on a phone opens this menu by accident: blocked, not reported.
    if (!strict && action === "context_menu") return;
    const itemId = shownRef.current?.itemId ?? null;
    const key = `${itemId ?? "none"}:${action}`;
    if (copyLogged.current.has(key)) return;
    copyLogged.current.add(key);
    void sendEvent(attempt.attemptId, "copy_blocked", itemId, { action });
  }

  const back = (
    <Link href={`/assignments/${attempt.assignmentId}`} className="inline-flex min-h-8 max-w-full items-center text-sm font-semibold">
      <span className="truncate">&larr; {attempt.reviewTitle}</span>
    </Link>
  );
  const errorBox = error && (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );

  if (phase === "loading") {
    return <PracticeSkeleton />;
  }

  if (phase === "device") {
    return (
      <div className="space-y-6">
        <PageTop>
          {back}
          <h1 className="mt-1 page-title">Practice needs full screen</h1>
        </PageTop>
        <Panel className="p-6">
          <p className="text-slate-600">{NEEDS_FULL_SCREEN}</p>
        </Panel>
      </div>
    );
  }

  if (phase === "closed") {
    return (
      <div className="space-y-6">
        <PageTop>{back}</PageTop>
        <Panel className="p-6">
          <p className="text-slate-700">This assignment isn&rsquo;t open for practice right now.</p>
        </Panel>
        <AnswerReview items={history} titleFor={titleFor} strict={strict} />
      </div>
    );
  }

  // Salty's line and face for the answer on screen; quiet and focused while a question waits.
  const answered = shown?.feedback;
  const saltyMood = answered
    ? reactionMood({
        isCorrect: answered.isCorrect,
        comeback: shown.comeback ?? false,
        reached: shown.reached ?? false,
        goal: Boolean(showStars && answered.stars?.goalReachedNow),
      })
    : "focused";
  const saltyLine = !answered
    ? null
    : // Reaching Proficient comes first; then the day's goal.
      showStars && answered.stars?.goalReachedNow && !shown.reached
      ? goalLine(answered.stars.goal)
      : reactionLine({
          isCorrect: answered.isCorrect,
          comeback: shown.comeback ?? false,
          reached: shown.reached ?? false,
          skill: titleFor.get(shown.objectiveId) ?? "this skill",
          explanation: Boolean(answered.explanation),
        });
  const onQuestion = phase === "card" || phase === "feedback";
  const saltyBeside = quest && onQuestion && saltyWidth > 0;

  const againButtons = (
    <>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={practiceAgain} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
          {pending ? "Starting…" : phase === "idle" ? "Start a new session" : "Practice again"}
        </button>
        <Link href={`/assignments/${attempt.assignmentId}`} className={secondaryButtonClass}>
          See my progress
        </Link>
      </div>
      {errorBox}
    </>
  );

  if ((phase === "summary" || phase === "idle") && quest) {
    return (
      <div className="space-y-6">
        <PageTop>{back}</PageTop>
        <QuestResults
          ended={phase === "idle" ? "idle" : "done"}
          answered={counts.answered}
          correct={counts.correct}
          voided={counts.voided}
          fullScreen={strict}
          reached={reachedRun}
          line={resultsLine({ answered: counts.answered, correct: counts.correct, reached: reachedRun })}
          mood={resultsMood({ answered: counts.answered, correct: counts.correct, reached: reachedRun })}
          stars={
            showStars && starInfo ? (
              <>
                <StarsSummary info={starInfo} />
                {attempt.quest?.race && <PeriodRace race={attempt.quest.race} who="student" />}
                <HowStars goal={starInfo.goal} intro={false} />
              </>
            ) : attempt.quest?.race ? (
              <PeriodRace race={attempt.quest.race} who="student" />
            ) : null
          }
        >
          {againButtons}
        </QuestResults>
        <AnswerReview items={history} titleFor={titleFor} strict={strict} />
      </div>
    );
  }

  if (phase === "summary" || phase === "idle") {
    return (
      <div className="space-y-6">
        <PageTop>
          {back}
          <h1 className="mt-1 page-title">
            {phase === "idle" ? "This session ended" : "Session complete"}
          </h1>
        </PageTop>
        <Panel className="p-6">
          {phase === "idle" && <p className="mb-2 text-slate-600">It ended after 30 minutes without activity.</p>}
          <p className="text-lg text-slate-900" data-testid="attempt-score">
            You got <strong>{counts.correct}</strong> of <strong>{counts.answered}</strong>{" "}
            {counts.answered === 1 ? "answer" : "answers"} right
            {counts.voided > 0
              ? strict
                ? `. ${counts.voided} ${counts.voided === 1 ? "question" : "questions"} didn't count because you left the review.`
                : `. ${swappedText(counts.voided)}`
              : "."}
          </p>
          {overallPct !== null && (
            <div className="mt-4 max-w-sm">
              <p className="text-sm text-slate-600">
                Practice score: <strong className="text-slate-900">{Math.round(overallPct)}%</strong>
              </p>
              <div className="mt-1.5">
                <ProgressBar value={overallPct} label={`Practice score ${Math.round(overallPct)}%`} />
              </div>
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={practiceAgain} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
              {pending ? "Starting…" : phase === "idle" ? "Start a new session" : "Practice again"}
            </button>
            <Link href={`/assignments/${attempt.assignmentId}`} className={secondaryButtonClass}>
              See my progress
            </Link>
          </div>
          {errorBox && <div className="mt-4">{errorBox}</div>}
        </Panel>
        <AnswerReview items={history} titleFor={titleFor} strict={strict} />
      </div>
    );
  }

  return (
    <div
      ref={areaRef}
      className="select-none [&:fullscreen]:overflow-x-hidden [&:fullscreen]:overflow-y-auto [&:fullscreen]:bg-white [&:fullscreen]:px-4 [&:fullscreen]:pb-8 sm:[&:fullscreen]:px-10"
      data-focus-page
      onCopy={handleBlocked}
      onCut={handleBlocked}
      onContextMenu={handleBlocked}
      onDragStart={handleBlocked}
      data-testid="practice-area"
    >
     <div className={`mx-auto space-y-6 ${saltyBeside ? "max-w-6xl" : onQuestion ? "max-w-4xl" : "max-w-3xl"}`}>
      {/* The one bar at the top: back, today's stars, the tools, the question's size and End session. */}
      <header className="page-top focus-bar flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 sideways:py-1" data-testid="practice-bar">
        <div className="min-w-0 flex-1 basis-44">
          {back}
          <p className="truncate text-sm text-slate-600" data-testid="session-tally" data-tour="session-tally">
            This session: {counts.answered} answered, {counts.correct} right
            {counts.voided > 0 && (strict ? <>, {counts.voided} didn&rsquo;t count</> : <>, {counts.voided} swapped</>)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* The start screen shows its own. */}
          {showStars && starInfo && !(phase === "gate" && !started) && <StarChip info={starInfo} />}
          {/* Opening a tool window stays inside the full-screen page, so it never counts as leaving. */}
          <StudentTools
            item={`practice:${attempt.assignmentId}`}
            sheetIds={attempt.referenceSheets}
            calculator={attempt.calculator}
            container={areaRef}
            onOpenChange={(open) => {
              panelOpenRef.current = open;
            }}
          />
          {onQuestion && <QuestionSizeButtons size={size} onChange={setSize} />}
          {attempt.quest?.classOn && <PlainLookSwitch plain={plain} onChange={setPlain} />}
          <button
            type="button"
            onClick={endSession}
            disabled={pending} aria-busy={pending}
            className={primaryButtonClass}
            data-tour="end-session"
          >
            End session
          </button>
        </div>
      </header>

      {grace && phase === "card" && (
        // Covers the page (and the question) until the student is back in full screen.
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-navy p-4" data-testid="fullscreen-grace">
          <Panel className="max-w-md p-6 text-center">
            <h2 className="text-lg font-semibold text-slate-900">You left full screen</h2>
            <p className="mt-2 text-sm text-slate-600">
              Go back within 5 seconds and this question still counts. Switching tabs or windows now means it
              won&rsquo;t.
            </p>
            <button
              type="button"
              onClick={() => void fullscreenTarget().requestFullscreen().catch(() => {})}
              className={`${primaryButtonClass} mt-5`}
            >
              Return to full screen
            </button>
          </Panel>
        </div>
      )}

      {/* The practice tour runs on the gate, before any question is showing. */}
      {phase === "gate" && (
        <GuidedTour tourKey="student_practice" steps={strict ? STUDENT_PRACTICE_TOUR : STUDENT_PRACTICE_TOUR_OPEN} show={showTour} />
      )}
      {phase === "gate" && quest && !started && (
        <QuestStart
          title={attempt.reviewTitle}
          skills={attempt.quest?.skills ?? []}
          fullScreen={strict}
          onStart={enterFullscreen}
          pending={pending}
          error={errorBox}
          stars={
            showStars && starInfo ? (
              <div className="space-y-3">
                <StarChip info={starInfo} />
                <HowStars goal={starInfo.goal} intro={attempt.quest?.starsIntro ?? false} />
                {attempt.quest?.race && <PeriodRace race={attempt.quest.race} who="student" />}
              </div>
            ) : attempt.quest?.race ? (
              <PeriodRace race={attempt.quest.race} who="student" />
            ) : null
          }
        />
      )}
      {phase === "gate" && !(quest && !started) && (
        <Panel className="p-6 text-center">
          <h2 className="text-lg font-semibold text-slate-900">{strict ? "Practice in full screen" : "Ready to practice?"}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            {strict ? (
              <>
                Stay on this screen while a question is showing. If you switch tabs, open another window or leave full
                screen, that question won&rsquo;t count, and your teacher will be notified.
              </>
            ) : (
              SWAP_RULE
            )}
          </p>
          <button
            type="button"
            onClick={enterFullscreen}
            disabled={pending} aria-busy={pending}
            className={`${primaryButtonClass} mt-5`}
            data-tour="enter-fullscreen"
          >
            {pending ? "Loading…" : strict ? "Enter full screen" : "Start"}
          </button>
          {errorBox && <div className="mt-4">{errorBox}</div>}
        </Panel>
      )}

      {phase === "voided" && !strict && (
        <Panel className="p-6">
          <p className="text-sm text-slate-700" role="status">
            {errorBox ? null : "Getting you a new question…"}
          </p>
          {errorBox && (
            <div className="space-y-4">
              {errorBox}
              <button type="button" onClick={deal} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
                Try again
              </button>
            </div>
          )}
        </Panel>
      )}

      {phase === "voided" && strict && (
        <Panel className="p-6">
          <div data-testid="voided-notice">
            <h2 className="text-lg font-semibold text-amber-800">That question won&rsquo;t count</h2>
            <p className="mt-2 text-sm text-slate-700">
              You left the review while a question was showing. It won&rsquo;t count, and your teacher will be
              notified. The question will come back later.
            </p>
          </div>
          <button type="button" onClick={enterFullscreen} disabled={pending} aria-busy={pending} className={`${primaryButtonClass} mt-5`}>
            {pending ? "Loading…" : "Continue in full screen"}
          </button>
          {errorBox && <div className="mt-4">{errorBox}</div>}
        </Panel>
      )}

      {swapped && phase === "card" && (
        <p role="status" className="rounded-lg bg-slate-100 px-4 py-2.5 text-sm text-slate-800" data-testid="swapped-notice">
          You switched away, so here&rsquo;s a new question. The last one doesn&rsquo;t count for or against you.
        </p>
      )}

      <div className={saltyBeside ? "flex items-start gap-6" : ""}>
      {saltyBeside && (
        <div className="sticky top-0 shrink-0 p-1" style={{ width: saltyWidth }}>
          <SaltySays layout="column" mood={saltyMood} line={saltyLine} />
        </div>
      )}
      {onQuestion && shown && (
        <div
          ref={cardRef}
          className="min-w-0 flex-1"
          style={{ zoom: size, "--question-size": size } as React.CSSProperties}
          data-question-card
          data-testid="question-card"
        >
        <Panel>
          <div className="border-b-2 border-greenline bg-gray px-5 py-3 sideways:px-4 sideways:py-2">
          {quest ? (
            <MissionHeader skill={titleFor.get(shown.objectiveId) ?? "this skill"} marks={marks[shown.objectiveId] ?? null} />
          ) : (
            <p className="text-base font-bold text-navy">{titleFor.get(shown.objectiveId)}</p>
          )}
          <NextGoal marks={marks[shown.objectiveId] ?? null} />
          </div>
          {/* A phone held sideways: the question and what's said about it at the left, the answers and the button at the right. */}
          <div className={`p-5 sideways:p-3 ${shown.answerType === "blanks" || isPlaced(shown.answerType) ? "" : "practice-sides"}`}>
          <div className="side-question">
          {shown.passage && <PassageView key={shown.passage.id} html={shown.passage.html} fold className="mb-4" />}
          {shown.answerType === "blanks" ? (
            <div className="text-xl leading-10 text-slate-900 sm:text-2xl sm:leading-11" data-testid="prompt">
              <BlanksText
                html={shown.promptHtml}
                text={shown.prompt}
                pictures={shown.pictures}
                layout={shown.blanks ?? []}
                values={phase === "feedback" ? (shown.filled ?? fills) : fills}
                onChange={(i, v) => setFills((old) => {
                  const next = [...old];
                  next[i] = v;
                  return next;
                })}
                onEnter={phase === "card" ? check : undefined}
                disabled={phase === "feedback" || pending}
                results={shown.feedback?.blanks?.results}
                shown={shown.feedback?.blanks?.shown}
                className="q-rich"
              />
            </div>
          ) : (
          <div className="text-xl leading-normal text-slate-900 sm:text-2xl sm:leading-normal sideways:text-lg" data-testid="prompt">
            <QuestionText text={shown.prompt} html={shown.promptHtml} pictures={shown.pictures} className="whitespace-pre-wrap" />
          </div>
          )}
          </div>
          {shown.answerType === "blanks" ? null : isPlaced(shown.answerType) ? (
            shown.ask && (
              <PlacedAnswer
                key={shown.itemId}
                type={shown.answerType}
                ask={shown.ask}
                given={phase === "feedback" ? (shown.given ?? given) : given}
                onChange={setGiven}
                disabled={phase === "feedback" || pending}
                marks={shown.feedback?.placed ?? null}
                pictures={shown.pictures}
              />
            )
          ) : shown.answerType === "number" ? (
            <div className="side-answers mt-5">
              <NumberAnswerInput
                value={typed}
                onChange={setTyped}
                asksUnit={shown.asksUnit}
                disabled={phase === "feedback" || pending}
                onEnter={phase === "card" ? check : undefined}
              />
            </div>
          ) : (
          <fieldset className="side-answers mt-5" disabled={phase === "feedback" || pending}>
            {shown.answerType === "choices" ? (
              <legend className="mb-2 text-sm text-slate-600" data-testid="select-all">
                {SELECT_ALL}
              </legend>
            ) : (
              <legend className="sr-only">Choose an answer</legend>
            )}
            <div className="space-y-2">
              {shown.choices.map((c, i) => {
                const f = shown.feedback;
                const multi = shown.answerType === "choices";
                const isSelected = multi ? (shown.ticked ?? ticked).includes(c.id) : (shown.selected ?? selected) === c.id;
                const isCorrect = multi ? Boolean(f?.choices?.correctChoiceIds.includes(c.id)) : f?.correctChoiceId === c.id;
                // The Quest look's motion: a quick pop on a right answer, a gentle
                // shake on a wrong one; none with reduced motion (the words stay).
                const motion =
                  quest && f && isSelected ? (isCorrect ? " motion-safe:animate-[quest-pop_400ms_ease-out]" : " motion-safe:animate-[quest-shake_400ms_ease-in-out]") : "";
                const tone = f ? (isCorrect ? "answer-right" : isSelected ? "answer-wrong" : "answer-other") : isSelected ? "answer-on" : "";
                return (
                  <label key={c.id} className={`answer ${tone}${motion}${isSelected && f?.choiceFeedback?.[c.id] ? " flex-wrap" : ""}`}>
                    {multi ? (
                      <input
                        type="checkbox"
                        value={c.id}
                        checked={isSelected}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setTicked((all) => (on ? [...all.filter((x) => x !== c.id), c.id] : all.filter((x) => x !== c.id)));
                        }}
                        className="sr-only"
                      />
                    ) : (
                      <input
                        type="radio"
                        name={`choice-${shown.itemId}`}
                        value={c.id}
                        checked={isSelected}
                        onChange={() => setSelected(c.id)}
                        className="sr-only"
                      />
                    )}
                    <span className={`answer-letter ${multi ? "rounded-md" : "rounded-full"}`}>
                      {LETTERS[i]}
                    </span>
                    <span className="min-w-0 flex-1 text-lg leading-normal">
                      <QuestionText as="span" text={c.body} html={c.body_html} pictures={shown.pictures} className="whitespace-pre-wrap text-slate-900" label="Picture in the choice" />
                    </span>
                    {f && isCorrect && <span className="text-sm font-bold text-accent-700">Correct answer</span>}
                    {f && isSelected && !isCorrect && <span className="text-sm font-bold text-red-700">Your answer</span>}
                    {f && isSelected && <PickedFeedback said={f.choiceFeedback?.[c.id]} />}
                  </label>
                );
              })}
            </div>
          </fieldset>
          )}

          {phase === "card" ? (
            <div className="side-button mt-5 space-y-3">
              {errorBox}
              <button
                type="button"
                onClick={check}
                disabled={
                  (isPlaced(shown.answerType)
                    ? !shown.ask || leftToPlace(shown.answerType, shown.ask, given) !== 0
                    : shown.answerType === "blanks"
                    ? !blanksFilled(shown, fills)
                    : shown.answerType === "number" ? !readAnswer(typed, shown.asksUnit) : shown.answerType === "choices" ? ticked.length === 0 : !selected) ||
                  pending
                }
                className={primaryButtonClass}
                data-testid="check-answer"
              >
                {pending ? "Checking…" : "Check answer"}
              </button>
            </div>
          ) : (
            shown.feedback && (
              <>
              <Feedback
                feedback={shown.feedback}
                choices={shown.choices}
                answerType={shown.answerType}
                objectiveTitle={titleFor.get(shown.objectiveId) ?? "this objective"}
                overallPct={overallPct}
                reached={shown.reached ?? false}
                salty={
                  quest ? (
                    <>
                      {!saltyBeside && <SaltySays mood={saltyMood} line={saltyLine} />}
                      {showStars && shown.feedback.stars && <StarAwardLine award={shown.feedback.stars} />}
                    </>
                  ) : null
                }
              />
              <div className="side-button mt-5 space-y-3">
                <button ref={nextRef} type="button" onClick={next} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
                  {pending ? "Loading…" : "Next card"}
                </button>
                {errorBox}
              </div>
              </>
            )
          )}
          </div>
        </Panel>
        </div>
      )}
      </div>
     </div>
    </div>
  );
}

function Feedback({
  feedback: f,
  choices,
  answerType,
  objectiveTitle,
  overallPct,
  reached,
  salty,
}: {
  feedback: AnswerFeedback;
  choices: { id: string }[];
  answerType: Shown["answerType"];
  objectiveTitle: string;
  overallPct: number | null;
  reached: boolean;
  /** Salty's reaction (the Quest look only). */
  salty?: React.ReactNode;
}) {
  const letter = LETTERS[choices.findIndex((c) => c.id === f.correctChoiceId)];
  const multi = f.choices ?? null;
  const o = f.objective;
  const speed = speedText(f);
  return (
    <div className="side-feedback mt-5 space-y-4" role="status">
      <p className={`message items-center text-lg font-bold ${f.isCorrect ? "message-good text-accent-700" : "message-bad text-red-700"}`}>
        <MessageIcon kind={f.isCorrect ? "good" : "bad"} />
        <span data-testid="answer-result">
        {f.isCorrect
          ? "Correct!"
          : f.placed && isPlaced(answerType)
            ? `Not quite. ${marksLine(answerType, f.placed)}`
            : f.blanks
            ? blanksLine(f.blanks.results.filter(Boolean).length, f.blanks.results.length)
            : multi
            ? notQuiteLine(multi)
            : f.numberAnswer
              ? `${hintFor(f.offPart)} The answer: ${shownAnswerText(f.numberAnswer)}.`
              : `Not quite. The answer is ${letter}.`}
        </span>
      </p>
      {multi && !f.isCorrect && (
        <p className="text-sm font-medium text-accent-800" data-testid="right-answers">
          {answersLine(rightLetters(choices, multi.correctChoiceIds))}
        </p>
      )}
      {reached && <GoalReached skill={objectiveTitle} />}
      {salty}
      {speed && (
        <p className="text-sm text-slate-600" data-testid="speed-feedback">
          {speed}
        </p>
      )}
      {f.choiceFeedback && <p className="sr-only">{choices.flatMap((c) => f.choiceFeedback?.[c.id] ?? []).join(" ")}</p>}
      {f.explanation && (
        <div className="rounded-lg bg-slate-50 px-4 py-3 text-base">
          <QuestionText text={f.explanation} html={f.explanationHtml} pictures={f.explanationPictures} className="whitespace-pre-wrap text-slate-700" label="Picture in the explanation" />
        </div>
      )}
      {o && (
        <p className="text-sm text-slate-600" data-testid="objective-feedback">
          {reached ? null : o.mastered ? (
            <strong className="text-accent-700">You&rsquo;re proficient in {objectiveTitle}.</strong>
          ) : f.marks ? (
            <>
              <span className="font-medium text-slate-800">{objectiveTitle}:</span>{" "}
              {goalText(Math.max(1, moreRightNeeded(f.marks, f.marks.length)))}
            </>
          ) : (
            <>
              <span className="font-medium text-slate-800">{objectiveTitle}:</span>{" "}
              {Math.min(o.distinctAnswered, MASTERY_RULE.distinct)} of {MASTERY_RULE.distinct} different questions
              answered · {o.windowCorrect} of your last 10 correct (need {MASTERY_RULE.windowRequired})
            </>
          )}
          {overallPct !== null && <>{reached ? "" : " · "}Practice score {Math.round(overallPct)}%</>}
        </p>
      )}
    </div>
  );
}

/** Practice while it loads: the bar and an empty panel, with no left menu. */
export function PracticeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" data-focus-page>
      <div className="page-top focus-bar mb-6 h-16" />
      <div className="panel h-96" />
    </div>
  );
}

function AnswerReview({ items, titleFor, strict }: { items: AttemptItem[]; titleFor: Map<string, string>; strict: boolean }) {
  if (items.length === 0) return null;
  return (
    <Panel title="This session">
      <ol className="divide-y divide-slate-100">
        {items.map((it, index) => (
          <li key={`${it.itemId}-${index}`} className="px-5 py-4">
            {it.voided ? (
              <p className={`text-sm ${strict ? "text-amber-800" : "text-slate-600"}`}>
                {strict
                  ? "A question was shown, but you left the review, so it didn’t count."
                  : "You switched away, so this question was swapped for another."}
              </p>
            ) : (
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 text-sm font-semibold ${it.isCorrect ? "text-accent-700" : "text-red-700"}`}>
                  {it.isCorrect ? "✓" : "✗"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500">
                    {titleFor.get(it.objectiveId)}
                    {it.responseMs != null && <> · {formatSeconds(it.responseMs)}</>}
                  </p>
                  {it.passage && <PassageView html={it.passage.html} fold className="my-2" />}
                  {it.answerType === "blanks" ? (
                    <BlanksText
                      html={it.promptHtml}
                      text={it.prompt ?? ""}
                      pictures={it.pictures}
                      layout={it.blanks ?? []}
                      values={it.blankAnswers ?? []}
                      disabled
                      results={it.blankResults}
                      shown={it.blanksShown}
                      testId="review-blanks"
                    />
                  ) : (
                    <QuestionText text={it.prompt ?? ""} html={it.promptHtml} pictures={it.pictures} />
                  )}
                  {isPlaced(it.answerType) && it.ask && <PlacedAnswer type={it.answerType} ask={it.ask} given={it.given ?? null} marks={it.placed ?? null} pictures={it.pictures} disabled />}
                  {it.answerType === "number" && (
                    <p className="mt-2 text-sm text-slate-700">
                      You answered {it.typedAnswer ? showNumber(it.typedAnswer) : "—"}
                      {it.typedUnit ? ` ${it.typedUnit}` : ""}
                      {!it.isCorrect && it.numberAnswer && (
                        <>
                          {" "}
                          · <span className="font-medium text-accent-800">The answer: {shownAnswerText(it.numberAnswer)}</span>
                          {it.offPart && it.offPart !== "number" && <span className="text-red-700"> ({it.offPart === "units" ? "check your units" : "check your significant figures"})</span>}
                        </>
                      )}
                    </p>
                  )}
                  {it.answerType === "choices" && !it.isCorrect && it.correctChoiceIds && (
                    <p className="mt-2 text-sm text-slate-700">
                      {notQuiteLine(tickCounts(it.selectedChoiceIds ?? [], it.correctChoiceIds)).replace(/^Not quite\. /, "")}{" "}
                      <span className="font-medium text-accent-800">{answersLine(rightLetters(it.choices, it.correctChoiceIds))}</span>
                    </p>
                  )}
                  <ul className="mt-2 space-y-1 text-sm">
                    {it.choices.map((c, i) => (
                      <li
                        key={c.id}
                        className={
                          (it.answerType === "choices" ? it.correctChoiceIds?.includes(c.id) : c.id === it.correctChoiceId)
                            ? "font-medium text-accent-800"
                            : (it.answerType === "choices" ? it.selectedChoiceIds?.includes(c.id) : c.id === it.selectedChoiceId)
                              ? "text-red-700 line-through"
                              : "text-slate-600"
                        }
                      >
                        <span className="flex gap-1">
                          <span>{LETTERS[i]}.</span>
                          <QuestionText as="span" text={c.body} html={c.body_html} pictures={it.pictures} className="" label="Picture in the choice" />
                        </span>
                        {it.choiceFeedback?.[c.id] && <PickedFeedback said={it.choiceFeedback[c.id]} small />}
                      </li>
                    ))}
                  </ul>
                  {it.explanation && (
                    <div className="mt-2 text-sm">
                      <QuestionText text={it.explanation} html={it.explanationHtml} pictures={it.pictures} className="whitespace-pre-wrap text-slate-600" label="Picture in the explanation" />
                    </div>
                  )}
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}
