"use client";

import type { StudentNote } from "@/lib/student-notes";
import { gradingNowText, whoText, type Together } from "@/lib/grading-together";
import { NotesWhileGrading } from "@/app/ui/student-notes";
import { useFreshOnBack } from "@/app/ui/fresh-on-return";
import { useGradingNow } from "@/app/ui/grading-now";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PassageView } from "@/app/ui/passage-view";
import { QuestionText } from "@/app/ui/question-text";
import { SavedCheck, type SaveState } from "@/app/ui/save-status";
import { AnswerPages } from "@/app/ui/answer-pages";
import { GivenAnswer } from "@/app/ui/written-answer";
import { OwnScore } from "@/app/ui/rubric/own-score";
import { AllRows, RowsState, ScoreRows } from "@/app/ui/rubric/score-rows";
import { rowComments, rowPoints, rowsSum, rubricShare, rubricTotal } from "@/lib/rubric";
import { mergeScores, takeMerged, type ScoreInput } from "@/lib/score-merge";
import { askConfirm } from "@/app/ui/confirm";
import { useFollow } from "@/app/ui/use-follow";
import { KIND_LABEL } from "@/lib/question-types";
import { num, parseScore, pointChoices } from "@/lib/grader";
import { plainText } from "@/lib/question-pictures";
import { gradeKey, gradingCards, isEmpty, leftOverall, leftText, questionName, sameGrade, type Grade, type Grades, type GradingCard, type GradingPaper, type GradingQuestion } from "@/lib/test-grading";
import { failedElsewhere, newerThanPage, onSends, rememberSaved, sendingElsewhere, sendsElsewhere, type Copy, startSending, stopSending, warnBeforeLeaving } from "@/lib/latest-grade";
import { gradeTestAnswer, gradeTestAnswerRubric } from "@/lib/test-actions";

// "Grade answers" (docs/review/question-types.md, part 5): every answer to one
// question, or everything by one student; points save as they're clicked.

/** With what was given here since the page was read: a page read just before a save, and here only after it, has older points. */
const latest = (grades: Grades, readAt: number): Grades => Object.fromEntries(Object.entries(grades).map(([k, g]) => [k, newerThanPage(k, readAt)?.grade ?? g]));

type By = "question" | "student";

/** As the page has them. */
const gradesOf = (papers: GradingPaper[]): Grades =>
  Object.fromEntries(papers.flatMap((p) => p.answers.map((a) => [gradeKey(p.attemptId, a.questionId), { points: a.points, comment: a.comment, rows: a.rows, rowComments: a.rowComments, own: a.own }])));

export function GradeAnswers({
  courseId,
  activityId,
  questions,
  papers,
  readAt,
  student = null,
  together,
  notes,
}: {
  courseId: string;
  activityId: string;
  questions: GradingQuestion[];
  papers: GradingPaper[];
  /** The server's clock, just before it read them. */
  readAt: number;
  /** Opens on this student. */
  student?: string | null;
  /** More than one person grades this class. */
  together: Together | null;
  /** My notes to see while I grade, by student. */
  notes: Record<string, StudentNote[]>;
}) {
  useFreshOnBack();
  const [grades, setGrades] = useState<Grades>(() => latest(gradesOf(papers), readAt));
  /** This copy of the page. One left for a few others is dropped, and opens as a new one while the old one's save goes on. */
  const [copy] = useState<Copy>(() => ({ own: 0 }));
  const sends = useSyncExternalStore(onSends, () => sendsElsewhere(copy), () => 0);
  // Back on this page after a score changed somewhere else, or a save from an older copy of it ended: that card starts
  // over from the new one. Compared with what's on the screen each time the page was read, not with what it said last.
  const rubrics = new Set(questions.filter((q) => q.rubric).map((q) => q.id));
  const [starts, setStarts] = useState<Record<string, number>>({});
  useFollow(
    { readAt, sends },
    () => {
      const now = latest(gradesOf(papers), readAt);
      // A rubric's points come from its rows and own score.
      const plain = (k: string, g: Grade) => (rubrics.has(k.split(".")[1]) ? { ...g, points: null } : g);
      const changed = Object.keys(now).filter((k) => !(k in grades && sameGrade(plain(k, grades[k]), plain(k, now[k]))));
      if (!changed.length) return;
      setGrades((all) => ({ ...all, ...Object.fromEntries(changed.map((k) => [k, now[k]])) }));
      setStarts((all) => ({ ...all, ...Object.fromEntries(changed.map((k) => [k, (all[k] ?? 0) + 1])) }));
    },
  );
  const startStudent = papers.findIndex((p) => p.studentId === student);
  const [by, setBy] = useState<By>(startStudent >= 0 ? "student" : "question");
  const [hide, setHide] = useState(false);
  const cards = useMemo(() => gradingCards(questions, papers, grades), [questions, papers, grades]);
  // Opens on the first question (and student) with something to grade.
  const [at, setAt] = useState<Record<By, number>>(() => {
    const waiting = gradingCards(questions, papers, grades).filter((c) => c.waiting);
    return {
      question: Math.max(0, questions.findIndex((q) => waiting.some((c) => c.question.id === q.id))),
      student: startStudent >= 0 ? startStudent : Math.max(0, papers.findIndex((p) => waiting.some((c) => c.paper.attemptId === p.attemptId))),
    };
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const now = at[by];
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    heading.current?.focus();
  }, [by, now]);

  const paper = by === "student" ? papers[now] : null;
  const open = useGradingNow(activityId, paper?.studentId ?? null, together !== null);
  const setWho = (p: GradingPaper) => whoText(together, p.settledBy) ?? "You";
  const nameOf = (p: GradingPaper) => [hide ? `Student ${papers.findIndex((x) => x.studentId === p.studentId) + 1}` : p.name, p.period, p.attempt].filter(Boolean).join(", ");
  const titleOf = (q: GradingQuestion) => questionName(q, plainText(q.prompt));
  const left = (list: GradingCard[]) => list.filter((c) => c.waiting).length;
  const rows =
    by === "question"
      ? questions.map((q) => ({ key: q.id, label: titleOf(q), sub: q.type === "paper" ? ("how" in q.ask && q.ask.how === "file" ? "File" : "On paper") : KIND_LABEL.written, left: left(cards.filter((c) => c.question.id === q.id)) }))
      : papers.map((p) => ({ key: p.attemptId, label: nameOf(p), sub: p.studentId in open ? gradingNowText(open[p.studentId]) : p.settled ? `${setWho(p)} set this score` : "", left: left(cards.filter((c) => c.paper.attemptId === p.attemptId)) }));
  // By student, "Next" passes over anyone another teacher has open.
  const after = by === "student" ? papers.findIndex((p, i) => i > now && !(p.studentId in open)) : now + 1;
  const last = after < 0 || after > rows.length - 1;
  const question = by === "question" ? questions[now] : null;
  // Number keys go to the first answer still waiting for its rubric.
  const shown = cards.filter((c) => (question ? c.question.id === question.id : c.paper.attemptId === paper?.attemptId));
  const keyed = shown.find((c) => c.question.rubric && c.waiting) ?? null;
  const go = (n: number) => {
    moved.current = true;
    setAt((a) => ({ ...a, [by]: n }));
  };

  return (
    <div className="mt-6 space-y-4" data-testid="grade-answers">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="segments" role="group" aria-label="Grade by">
          {(["question", "student"] as const).map((b) => (
            <button key={b} type="button" className="segment" aria-pressed={by === b} onClick={() => setBy(b)}>
              One {b} at a time
            </button>
          ))}
        </div>
        <div className="flex items-center gap-4">
          <p className="text-sm font-semibold text-slate-900" role="status" data-testid="left-to-grade">
            {leftOverall(left(cards))}
          </p>
          <button type="button" className={secondaryButtonClass} onClick={() => setHide(!hide)}>
            {hide ? "Show names" : "Hide names"}
          </button>
        </div>
      </div>

      <div className="grid items-start grid-cols-1 gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label={by === "question" ? "Questions" : "Students"} className="panel overflow-hidden lg:sticky lg:top-4">
          <ul className="max-h-60 divide-y divide-slate-200 overflow-y-auto lg:max-h-[75vh]">
            {rows.map((r, i) => (
              <li key={r.key}>
                <button
                  type="button"
                  aria-current={i === now ? "true" : undefined}
                  onClick={() => go(i)}
                  className={`flex min-h-12 w-full items-center justify-between gap-2 border-l-4 px-3 py-2 text-left text-sm ${i === now ? "border-accent-600 bg-slate-100" : "border-transparent hover:bg-slate-50"}`}
                  data-testid="grading-row"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-slate-900">{r.label}</span>
                    {r.sub && <span className="block text-xs text-slate-600">{r.sub}</span>}
                  </span>
                  <LeftTag left={r.left} />
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <section className="panel min-w-0" aria-labelledby="grading-title">
          <div className="space-y-2 border-b border-slate-200 bg-slate-50 px-5 py-4">
            <h2 id="grading-title" ref={heading} tabIndex={-1} className="text-lg font-semibold text-slate-900 outline-none">
              {question ? titleOf(question) : paper ? nameOf(paper) : ""}
            </h2>
            {question && <Asked question={question} />}
            {paper && paper.studentId in open && (
              <p className="w-fit rounded-md bg-late px-2 py-0.5 text-sm font-semibold text-lateink" data-testid="grading-now">
                {gradingNowText(open[paper.studentId])}
              </p>
            )}
            {paper && <NotesWhileGrading key={paper.studentId} courseId={courseId} name={hide ? null : paper.name} notes={notes[paper.studentId]} />}
            {paper?.settled && <p className="text-sm text-slate-700">{setWho(paper)} set a score for this whole paper, so it doesn&rsquo;t wait for these points.</p>}
          </div>
          <ul className="divide-y divide-slate-200">
            {shown.map((c) => {
              const key = gradeKey(c.paper.attemptId, c.question.id);
              const newer = newerThanPage(key, readAt, together?.me ?? null);
              const elsewhere = sendingElsewhere(key, copy);
              return (
              <Card
                key={`${key}:${starts[key] ?? 0}`}
                me={together?.me ?? null}
                waitFor={elsewhere}
                problem={failedElsewhere(key, copy, grades[key])}
                onSaving={(g) => startSending(key, g, copy)}
                onSaved={(problem) => stopSending(key, problem)}
                card={c}
                head={question ? nameOf(c.paper) : titleOf(c.question)}
                asked={!question}
                note={question ? <NotesWhileGrading courseId={courseId} name={hide ? null : c.paper.name} notes={notes[c.paper.studentId]} /> : null}
                who={whoText(together, newer ? newer.by : c.answer.by)}
                keys={c === keyed && !elsewhere}
                grade={grades[key]}
                onGrade={(g) => setGrades((all) => ({ ...all, [key]: g }))}
              />
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3">
            <span className="text-sm text-slate-600">Points save as you click.</span>
            {rows.length > 1 && (
              <button type="button" className={primaryButtonClass} onClick={() => go(last ? 0 : after)} data-testid="grade-next">
                {last ? "Back to the start" : `Next: ${rows[after].label.replace(/^Question/, "question")}`}
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function LeftTag({ left }: { left: number }) {
  return (
    <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${left > 0 ? "bg-late text-lateink" : "bg-accent-50 text-accent-900"}`}>
      {left === 0 && <span aria-hidden="true">✓ </span>}
      {leftText(left)}
    </span>
  );
}

function Asked({ question: q }: { question: GradingQuestion }) {
  return (
    <>
      {q.passage && <PassageView html={q.passage.html} fold />}
      <QuestionText text={q.prompt} html={q.promptHtml} pictures={q.pictures} />
      {q.looking && (
        <p className="text-sm whitespace-pre-wrap text-slate-700" data-testid="looking-for">
          <span className="font-semibold">What you&rsquo;re looking for:</span> {q.looking}
        </p>
      )}
    </>
  );
}

function Card({
  card: { paper, question, answer, waiting },
  head,
  asked,
  note,
  who,
  keys,
  grade,
  onGrade,
  onSaving,
  onSaved,
  me,
  waitFor,
  problem: goneProblem,
}: {
  card: GradingCard;
  head: string;
  /** Show the question too (one student at a time). */
  asked: boolean;
  /** My notes about this student, one question at a time. */
  note: React.ReactNode;
  /** Who graded it, when more than one person grades this class. */
  who: string | null;
  /** Number keys pick a level here. */
  keys: boolean;
  grade: Grade;
  onGrade: (g: Grade) => void;
  /** Given, and on its way. */
  onSaving: (g: Grade) => void;
  /** It's in, or `tried` isn't. */
  onSaved: (problem?: { tried: Grade; message: string }) => void;
  me: string | null;
  /** An older copy of this page is still saving this answer's points. */
  waitFor: boolean;
  /** Points given on an older copy of this page didn't save. */
  problem: string | null;
}) {
  const choices = pointChoices(answer.max);
  const [typed, setTyped] = useState(grade.points === null ? "" : num(grade.points));
  const [open, setOpen] = useState(grade.comment !== "");
  const [comment, setComment] = useState(grade.comment);
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  // The own score box starts from what's saved again each time this goes up.
  const [resets, setResets] = useState(0);
  // Saves go one at a time, the newest last; `kept` is what the database has.
  const kept = useRef<Grade>(grade);
  // The same as the database gave it, to notice when it changes there.
  const seen = useRef<Grade>(grade);
  const next = useRef<Grade | null>(null);
  const busy = useRef(false);
  // Sent without an answer: any of these may be saved.
  const unanswered = useRef<Grade[]>([]);
  // Typed, and not sent yet.
  const waitingToSend = useRef<Grade | null>(null);
  const later = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rubric = question.rubric;

  /** `wait`: typing, so it's saved a moment after the last letter. */
  function save(g: Grade, wait = false) {
    onGrade(g);
    onSaving(g);
    if (later.current) clearTimeout(later.current);
    later.current = null;
    waitingToSend.current = wait ? g : null;
    if (!wait) return void store(g);
    later.current = setTimeout(() => {
      const typed = waitingToSend.current;
      waitingToSend.current = null;
      if (typed) void store(typed);
    }, 600);
  }
  async function store(g: Grade) {
    next.current = g;
    if (busy.current) return;
    busy.current = true;
    setState("saving");
    setError(null);
    while (next.current) {
      const now: Grade = next.current;
      next.current = null;
      let problem: string | undefined;
      let elsewhere: Grade | undefined;
      let at: number | undefined;
      let by: string | null = null;
      let points: number | null = now.points;
      try {
        const r = rubric
          ? await gradeTestAnswerRubric(paper.attemptId, question.id, now.rows, now.rowComments, now.comment, now.own, seen.current)
          : await gradeTestAnswer(paper.attemptId, question.id, now.points, now.comment, seen.current);
        problem = r.error;
        elsewhere = r.now;
        at = r.at;
        by = r.by ?? null;
        if ("points" in r) points = (r.points as number | null | undefined) ?? null;
      } catch {
        problem = "Couldn't save. Check your connection and try again.";
        unanswered.current = [...unanswered.current.slice(-9), now];
      }
      if (problem && !elsewhere && !next.current && waitingToSend.current) {
        // Typed meanwhile: that's tried at once, so what's on the page is what gets saved.
        next.current = waitingToSend.current;
        waitingToSend.current = null;
      }
      if (elsewhere) {
        if (at !== undefined) rememberSaved(gradeKey(paper.attemptId, question.id), elsewhere, at, by);
        await putIn(now, elsewhere);
      }
      else if (!problem) {
        kept.current = now;
        seen.current = { ...now, points };
        if (at !== undefined) rememberSaved(gradeKey(paper.attemptId, question.id), seen.current, at, me);
        unanswered.current = [];
      }
      else if (!next.current) {
        // Back to what's saved, so the page never shows points that aren't.
        onGrade({ ...kept.current });
        setTyped(kept.current.points === null ? "" : num(kept.current.points));
        setResets((n) => n + 1);
        setError(problem);
        setState("failed");
        busy.current = false;
        onSaved({ tried: now, message: problem });
        return;
      }
    }
    busy.current = false;
    // Typed since, and not sent yet: still on its way.
    if (!waitingToSend.current) onSaved();
    setState("saved");
  }
  /**
   * Changed in another window, or by another teacher, since it was opened
   * here: what they changed goes in, and only what was changed here is saved
   * over it. Both changed the same thing: the teacher says which.
   */
  async function putIn(sent: Grade, elsewhere: Grade) {
    const now: Grade = rubric ? { ...elsewhere, rows: rowPoints(rubric, elsewhere.rows), rowComments: rowComments(rubric, elsewhere.rowComments) } : { ...elsewhere, rows: [], rowComments: [], own: null };
    const input = (g: Grade): ScoreInput => ({ points: g.rows, comments: g.rowComments, typed: rubric ? g.own : g.points, note: g.comment });
    const output = (i: ScoreInput): Grade => {
      const g = { points: rubric ? null : i.typed, comment: i.note, rows: i.points, rowComments: i.comments, own: rubric ? i.typed : null };
      return rubric ? withRubric(g) : g;
    };
    const changed = mergeScores(input(kept.current), input(sent), input(now));
    // This window's own save, whose answer got lost: what's given now is just the newest.
    const own = unanswered.current.some((g) => sameGrade(rubric ? { ...now, points: g.points } : now, g));
    unanswered.current = [];
    const { merged, clash } = changed.clash.length && own ? { merged: input(sent), clash: [] } : changed;
    const mine =
      clash.length === 0 ||
      (await askConfirm({
        message: `Save over the newer ${clash.includes("score") ? "score" : clash.includes("note") ? "comment" : "rubric comments"} for ${head}? It was changed in another window, or by another teacher, after you opened it here.`,
        action: "Save mine over it",
        stay: "Keep the newer one",
        danger: true,
      }));
    kept.current = now;
    seen.current = elsewhere;
    const here = !mine ? now : output(takeMerged(input(waitingToSend.current ?? next.current ?? sent), input(sent), merged));
    next.current = mine ? here : null;
    waitingToSend.current = null;
    onGrade(here);
    onSaving(here);
    setTyped(here.points === null ? "" : num(here.points));
    if (here.comment) setOpen(true);
    setComment((c) => (!mine || c.trim() === sent.comment ? here.comment : c));
    setResets((n) => n + 1);
  }
  const give = (points: number | null) => {
    setTyped(points === null ? "" : num(points));
    save({ ...grade, points, comment: comment.trim() });
  };
  function leaveBox() {
    const p = parseScore(typed, answer.max);
    if (!p.ok) {
      setError(p.message);
      setState("failed");
      return;
    }
    if (p.value !== grade.points) give(p.value);
    else if (state === "failed") {
      setError(null);
      setState("idle");
    }
  }
  // Still in a box that hasn't been left: a reload would lose it.
  const typedNow = parseScore(typed, answer.max);
  const inBox = comment.trim() !== grade.comment.trim() || (!rubric && (!typedNow.ok || typedNow.value !== grade.points));
  const boxKey = `${gradeKey(paper.attemptId, question.id)}:box`;
  useEffect(() => {
    warnBeforeLeaving(boxKey, inBox);
    return () => warnBeforeLeaving(boxKey, false);
  }, [boxKey, inBox]);
  const share = rubric ? rubricShare(rubric, grade.rows, answer.max) : null;
  /** The points once every row is scored: the teacher's own, else the rubric's. */
  const withRubric = (g: Grade): Grade => {
    const gives = rubric ? rubricShare(rubric, g.rows, answer.max) : null;
    return { ...g, points: gives === null ? null : (g.own ?? gives) };
  };
  const setRows = (rows: Grade["rows"]) => save(withRubric({ ...grade, rows }));
  const onPaper = "how" in question.ask && question.ask.how === "paper";
  return (
    <li className={`grid gap-x-6 gap-y-3 px-5 py-4 ${rubric ? "lg:grid-cols-[minmax(0,1fr)_24rem]" : "lg:grid-cols-[minmax(0,1fr)_20rem]"}`} data-testid="grading-card">
      <div className="min-w-0 space-y-2">
        <h3 className="font-semibold text-slate-900">{head}</h3>
        {note}
        {asked && <Asked question={question} />}
        {onPaper ? (
          <p className="text-slate-700">
            On paper{answer.position !== question.number && ` (Question ${answer.position} on their paper)`}. Read the page, then give points.
            {!answer.given && " They didn’t tick “I did this one”."}
            {paper.pages.some((p) => p.questionId === null) && " Their photos of all their paper answers:"}
          </p>
        ) : (
          <GivenAnswer ask={question.ask} given={answer.given} />
        )}
        <AnswerPages pages={paper.pages.filter((p) => p.questionId === (onPaper ? null : question.id))} who={head} />
      </div>
      <fieldset className="min-w-0 space-y-3" disabled={waitFor}>
        {rubric ? (
          <div className="overflow-hidden rounded-lg border border-itemline" role="group" aria-label={`Rubric for ${head}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-itemline bg-gray px-4 py-2">
              <p className="text-lg font-semibold tabular-nums" data-testid="answer-rows-total">
                {grade.rows.every((p) => p === null) ? "–" : num(rowsSum(grade.rows) ?? 0)} <span className="text-sm font-medium text-slate-600">of {num(rubricTotal(rubric))}</span>
              </p>
              <RowsState rubric={rubric} points={grade.rows} />
              {(rubricTotal(rubric) !== answer.max || (share !== null && grade.points !== share)) && (
                <p className="w-full text-sm text-slate-700">
                  {grade.points === null ? `This question is worth ${num(answer.max)}, so the rubric is scaled to fit.` : `Counts as ${num(grade.points)} of ${num(answer.max)}.`}
                </p>
              )}
              <div className="flex w-full flex-wrap gap-2">
                <AllRows rubric={rubric} points={grade.rows} onAll={setRows} />
                {rubric.rows.some((r) => r.desc || r.levels.some((l) => l.desc)) && (
                  <button type="button" className={smallSecondaryButtonClass} aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>
                    {showAll ? "Hide descriptions" : "Show descriptions"}
                  </button>
                )}
                <OwnScore
                  key={resets}
                  who={`${head}:`}
                  gives={share}
                  outOf={answer.max}
                  most={answer.max}
                  own={grade.own}
                  counts={false}
                  seenBy="Students"
                  onOwn={(own, wait) => save(withRubric({ ...grade, own }), wait)}
                />
              </div>
            </div>
            <ScoreRows
              rubric={rubric}
              points={grade.rows}
              comments={grade.rowComments}
              keys={keys}
              descriptions={showAll}
              onPoints={(i, v) => setRows(grade.rows.map((p, j) => (j === i ? v : p)))}
              onComment={(i, text) => save({ ...grade, rowComments: grade.rowComments.map((c, j) => (j === i ? text : c)) }, true)}
            />
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Points for ${head}`}>
          {choices?.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={grade.points === n}
              aria-label={`${num(n)} of ${num(answer.max)} points for ${head}`}
              onClick={() => give(grade.points === n ? null : n)}
              className={`min-h-11 min-w-11 rounded-lg border px-2 font-semibold tabular-nums ${grade.points === n ? "border-navy bg-navy text-white" : "border-box bg-white text-slate-900 hover:bg-slate-100"}`}
            >
              {num(n)}
            </button>
          ))}
          <label className="flex items-center gap-2 text-sm whitespace-nowrap text-slate-600">
            <span className="w-16">
            <input
              type="text"
              inputMode="decimal"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onBlur={leaveBox}
              onKeyDown={(e) => e.key === "Enter" && leaveBox()}
              aria-label={`Type points for ${head}, out of ${num(answer.max)}`}
              className={`${inputClass} mt-0 text-right`}
            />
            </span>
            of {num(answer.max)}
          </label>
        </div>
        )}
        <p className="flex min-h-5 flex-wrap items-center gap-x-3 text-sm">
          {waiting ? <span className="text-slate-600">To grade</span> : grade.points === null && isEmpty(question, answer.given) && <span className="text-slate-600">Counts as 0</span>}
          {who && grade.points !== null && <span className="text-slate-600" data-testid="scored-by">Graded by {who === "You" ? "you" : who}</span>}
          {waitFor ? <span className="text-slate-600">Saving…</span> : state === "idle" && goneProblem ? <SavedCheck state="failed" error={goneProblem} /> : <SavedCheck state={state} error={error} />}
        </p>
        {open ? (
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Comment for the student
              <textarea
                rows={3}
                maxLength={5000}
                value={comment}
                autoFocus={comment === ""}
                onChange={(e) => setComment(e.target.value)}
                onBlur={() => {
                  if (comment.trim() !== grade.comment) save({ ...grade, comment: comment.trim() });
                }}
                className={inputClass}
                data-testid="answer-comment"
              />
            </label>
            <p className="mt-0.5 text-sm text-slate-500">They see it with their score.</p>
          </div>
        ) : (
          <button type="button" className={secondaryButtonClass} onClick={() => setOpen(true)}>
            Add a comment
          </button>
        )}
      </fieldset>
    </li>
  );
}
