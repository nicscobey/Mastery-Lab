"use client";

import { useEffect, useRef, useState } from "react";
import { DetailsCaret } from "@/app/ui/caret";
import { Parts, besideText } from "@/app/ui/class-grade";
import { GradeNextSteps } from "@/app/ui/grade-next-steps";
import { GradeWhatIf } from "@/app/ui/grade-what-if";
import { LetterScale } from "@/app/ui/letter-scale";
import { MyScores } from "@/app/ui/my-scores";
import { SemesterChips } from "@/app/ui/semester-chips";
import { OverPage } from "@/app/ui/over-page";
import type { MissedLeft } from "@/lib/after-score";
import { gradeText } from "@/lib/class-grade";
import { dropLines } from "@/lib/drop-lowest";
import { markGradesSeen } from "@/lib/grades-page-actions";
import { classGradesPath, familyGradesPath } from "@/lib/paths";
import { dayText, hasStarted, rulesText, termName, termsOf } from "@/lib/semesters";
import type { StudentClassGrade } from "@/lib/student-class-grade";
import { gradeWith, groupOf, pretendPercents, allItems, weekChange, weekChangeText } from "@/lib/what-if";

// The Grades page (docs/grades-page-design.md), for a student and, word for
// word about them, for an observer. Every number on it is the class grade
// worked out by lib/class-grade.ts; pretend scores live only in this page.

/** Who the words are for: the student, or an observer reading about them. */
export type GradeWords = { observed: string | null; you: string; You: string; your: string; Your: string };
const wordsFor = (name: string | null): GradeWords =>
  name === null ? { observed: null, you: "you", You: "You", your: "your", Your: "Your" } : { observed: name, you: name, You: name, your: `${name}’s`, Your: `${name}’s` };

const points = (n: number) => String(Math.round(n * 100) / 100);
const plural = (n: number, word: string) => `${points(n)} ${word}${n === 1 ? "" : "s"}`;
const withGrade = (g: { overall: number | null; letter: string | null }) => [g.overall === null ? "none yet" : gradeText(g.overall), g.letter].filter(Boolean).join(" ");

export function MyGrades({
  g,
  courseId,
  now,
  observed = null,
  missed,
  links,
  notes,
  graph,
}: {
  g: StudentClassGrade;
  courseId: string;
  /** When the page was read, for "since last week". */
  now: number;
  /** An observer's page: the student's id and first name. */
  observed?: { studentId: string; name: string } | null;
  /** Scores with skills still to practice (docs/after-score-design.md). */
  missed: MissedLeft[];
  /** Each item's page, when it can be opened, and the teacher's note, by item. */
  links: Record<string, string>;
  notes: Record<string, React.ReactNode>;
  /** Its grade over time; nothing before there's a grade. */
  graph: React.ReactNode;
}) {
  const w = wordsFor(observed?.name ?? null);
  const isStudent = observed === null;
  useEffect(() => {
    if (isStudent && g.currentYear) void markGradesSeen(courseId).catch(() => {});
  }, [courseId, isStudent, g.currentYear]);

  const nothing = g.items.length === 0 && g.toCome.length === 0;
  // The other semester is one tap away, once there's something in it.
  const chips = g.term && (g.elsewhere > 0 || g.term !== g.terms!.current) && (
    <SemesterChips
      terms={termsOf(g.terms)}
      selected={g.term}
      hrefFor={(t) => (observed ? familyGradesPath(observed.studentId, courseId, t) : classGradesPath(courseId, { semester: t }))}
    />
  );
  if (nothing && !(g.term && g.elsewhere > 0)) {
    return <Empty>No graded work yet. {w.Your} grades will show here once {observed ? "the" : "your"} teacher assigns something that counts.</Empty>;
  }
  return (
    <div className="space-y-4">
      {chips}
      {nothing ? <Empty>Nothing in {termName(g.term!)} counts for a grade yet.</Empty> : <Page key={g.term} g={g} courseId={courseId} now={now} w={w} studentId={observed?.studentId ?? null} missed={missed} links={links} notes={notes} graph={graph} />}
    </div>
  );
}

function Page({
  g,
  courseId,
  now,
  w,
  studentId,
  missed,
  links,
  notes,
  graph,
}: {
  g: StudentClassGrade;
  courseId: string;
  now: number;
  w: GradeWords;
  studentId: string | null;
  missed: MissedLeft[];
  links: Record<string, string>;
  notes: Record<string, React.ReactNode>;
  /** Its grade over time; nothing before there's a grade. */
  graph: React.ReactNode;
}) {
  const [trying, setTrying] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [category, setCategory] = useState<string | null>(null);
  const scores = useRef<HTMLDivElement>(null);
  const pretend = pretendPercents(allItems(g), typed);

  function start(fill: Record<string, string> = {}) {
    setTyped(fill);
    setTrying(true);
    setCategory(null);
    requestAnimationFrame(() => scores.current?.scrollIntoView({ block: "start" }));
  }
  const stop = () => {
    setTrying(false);
    setTyped({});
  };

  return (
    <div>
      {trying && <PretendStrip g={g} w={w} pretend={pretend} clear={() => setTyped({})} stop={stop} />}
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="contents lg:block lg:space-y-4">
          <div className="order-1 min-w-0">
            <GradePanel g={g} now={now} w={w} category={category} pick={(id) => setCategory(category === id ? null : id)} />
          </div>
          <div className="order-5 min-w-0">
            <HowItWorks g={g} w={w} />
          </div>
        </div>
        <div className="contents lg:block lg:space-y-4">
          <GradeNextSteps g={g} w={w} missed={missed} links={links} />
          {graph && <div className="order-2 min-w-0">{graph}</div>}
          {!g.closed && <GradeWhatIf g={g} w={w} trying={trying} start={start} />}
          <div className="order-4 min-w-0 scroll-mt-28" ref={scores}>
            <MyScores
              g={g}
              w={w}
              courseId={courseId}
              studentId={studentId}
              links={links}
              notes={notes}
              category={category}
              setCategory={setCategory}
              trying={trying}
              typed={typed}
              type={(id, text) => setTyped((t) => ({ ...t, [id]: text }))}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The yellow strip while trying scores: what they'd make, beside the real grade. */
function PretendStrip({ g, w, pretend, clear, stop }: { g: StudentClassGrade; w: GradeWords; pretend: Map<string, number>; clear: () => void; stop: () => void }) {
  const some = pretend.size > 0;
  return (
    <div
      className="pretend-strip sticky z-20 mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-lg border border-[#7a5200] bg-[#fff0c2] px-4 py-2.5 text-sm text-ink print:hidden"
      data-testid="pretend-strip"
    >
      <div role="status">
        {some ? (
          <p>
            <span className="font-semibold">Pretend grade</span>{" "}
            <strong className="ml-1 text-xl tabular-nums" data-testid="pretend-grade">
              {withGrade(gradeWith(g, pretend))}
            </strong>
            <span className="ml-3">
              {w.Your} real grade is {withGrade(g.grade)}.
            </span>
          </p>
        ) : (
          <p className="font-semibold">Type a pretend score beside any work below.</p>
        )}
        <p className={some ? "max-sm:hidden" : ""}>Pretend scores aren’t saved, and nobody else sees them.</p>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn btn-small btn-plain" onClick={clear}>
          Clear scores
        </button>
        <button type="button" className="btn btn-small btn-main" onClick={stop}>
          Done
        </button>
      </div>
      <OverPage />
    </div>
  );
}

const CLOSED_TEXT = {
  saved: "This is your final grade. Work graded after it closed doesn’t change it.",
  waiting: "Your teacher hasn’t shared this yet: a score in your final grade isn’t shared.",
  none: "It closed before you had a grade in it.",
};
const closedText = (g: StudentClassGrade, w: GradeWords) => {
  const text = CLOSED_TEXT[g.closed!];
  return w.observed ? text.replace("Your teacher", "The teacher").replace("your final", `${w.your} final`).replace("before you", `before ${w.you}`) : text;
};

function GradePanel({ g, now, w, category, pick }: { g: StudentClassGrade; now: number; w: GradeWords; category: string | null; pick: (id: string) => void }) {
  const { overall, letter, counted, categories } = g.grade;
  const waitingFor = g.items.filter((i) => groupOf(i) === "waiting");
  const waiting = waitingFor.length;
  // Its points so far are just beside this, so it's named.
  const soFar = waiting === 1 && waitingFor[0].soFar ? waitingFor[0].title : null;
  const change = weekChange(g, now);
  const teacher = w.observed ? "the teacher" : "your teacher";
  return (
    <section aria-labelledby="class-grade" className="panel overflow-hidden" data-testid="my-class-grade">
      <h2 id="class-grade" className="bar px-4 py-2 text-lg font-bold">
        {g.closed ? `${g.term ? `${termName(g.term)} grade` : "Class grade"} · Closed` : g.term ? `${termName(g.term)} grade so far` : "Class grade so far"}
      </h2>
      <div className="px-4 py-4">
        <p className={`font-semibold tracking-tight tabular-nums text-slate-900 ${overall === null ? "text-2xl" : "text-5xl"}`}>
          <span data-testid="class-grade-number">{overall !== null ? gradeText(overall) : g.closed === "waiting" ? "Not shared yet" : g.closed ? "No grade" : "No grade yet"}</span>
          {letter && (
            <span className="ml-4" data-testid="class-grade-letter">
              {letter}
            </span>
          )}
        </p>
        {change && (
          <p className={`mt-2 flex items-start gap-1.5 text-sm font-medium ${change.by > 0 ? "text-accent-700" : "text-slate-700"}`} data-testid="week-change">
            {Math.abs(change.by) > 0.04 && <Arrow down={change.by < 0} />}
            <span className="min-w-0">{weekChangeText(change)}</span>
          </p>
        )}
        <p className="mt-2 text-sm text-slate-600">
          {g.closed
            ? closedText(g, w)
            : overall === null
              ? `${w.Your} grade starts as soon as the first score is in and ${teacher} has shared it.`
              : `From ${plural(counted, "graded item")}.`}
          {g.term && !hasStarted(g.terms!, g.term) && ` ${termName(g.term)} hasn’t started: this work counts there, not in ${termName(g.terms!.current)}.`}
          {g.beside && ` ${besideText(g)}`}
          {!g.closed && soFar && ` ${soFar} isn’t in ${w.your} grade yet.`}
          {!g.closed && !soFar && waiting > 0 && ` ${waiting === 1 ? `1 item ${w.you} handed in isn’t` : `${waiting} items ${w.you} handed in aren’t`} in it yet.`}
        </p>
      </div>
      {categories.length > 0 && !(g.closed && g.closed !== "saved") && (
        <>
          <ul className="divide-y divide-slate-200 border-t border-itemline">
            {categories.map((c) => (
              <li key={c.id} data-testid="grade-category">
                <button
                  type="button"
                  className={`block w-full px-4 py-2.5 text-left text-sm hover:bg-slate-50 ${category === c.id ? "bg-gray" : ""}`}
                  aria-pressed={category === c.id}
                  onClick={() => pick(c.id)}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      <span className="font-semibold text-slate-900">{c.name}</span>
                      {g.setup.weighted && <span className="text-slate-600"> · {points(c.weight)}%</span>}
                    </span>
                    {c.average !== null && <span className="font-semibold tabular-nums">{gradeText(c.average)}</span>}
                  </span>
                  {c.average === null ? (
                    <span className="mt-0.5 block text-slate-600">Nothing graded yet, so it doesn’t count yet.</span>
                  ) : (
                    <>
                      <span className="mt-1.5 block h-2 overflow-hidden rounded-full border border-box bg-white" aria-hidden="true">
                        <span className="block h-full bg-[#00682f]" style={{ width: `${Math.min(100, Math.max(0, c.average))}%` }} />
                      </span>
                      <span className="mt-1 block text-slate-600">
                        {points(c.earned)} of {plural(c.possible, "point")}
                        {c.dropped > 0 && `, with ${plural(c.dropped, "score")} dropped`}
                        {c.extra > 0 && `, with ${plural(c.extra, "extra credit point")}`}
                      </span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <p className="border-t border-slate-200 px-4 py-2.5 text-sm text-slate-600 print:hidden">Pick a category to see only its scores.</p>
        </>
      )}
      {g.grade.parts && g.closed !== "waiting" && (
        <div className="border-t border-itemline">
          <h3 className="px-5 pt-3 text-sm font-semibold text-navy">What it’s made of</h3>
          <Parts parts={g.grade.parts} />
        </div>
      )}
    </section>
  );
}

function Arrow({ down }: { down: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={`mt-0.5 size-4 shrink-0 ${down ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 13V3M4 7l4-4 4 4" />
    </svg>
  );
}

/** How the number is worked out, in words. */
function HowItWorks({ g, w }: { g: StudentClassGrade; w: GradeWords }) {
  const { weighted, categories, letters } = g.setup;
  const lines = [
    "Work counts as soon as it’s graded and the teacher has shared the score. Practice counts once it’s due, or sooner once every skill is Proficient. It earns part credit on the way there.",
    categories.length === 0
      ? "The grade is the points earned out of the points possible, so bigger items count more."
      : weighted
        ? "In each category, the score is the points earned out of the points possible, so bigger items count more. Then each category counts for its share of the grade."
        : "The grade is the points earned out of the points possible, so bigger items count more. The categories only group the items.",
    ...(weighted && categories.length > 0 ? ["A category with nothing graded yet is left out, and the others share its part until something is graded."] : []),
    ...dropLines(categories).map((l) => `${l} STEMwise leaves out what hurts the category most, and that can change as new scores come in.`),
    ...(g.term && g.terms
      ? [
          `${g.terms.quarters ? "Each quarter and semester" : "Each semester"} has its own grade. Work counts in the ${g.terms.quarters ? "quarter" : "semester"} it’s due in, even with extra days. Semester 1 ends ${dayText(g.terms.s1EndsOn)}.`,
          ...rulesText(g.terms.rules).slice(1),
        ]
      : []),
    "Missing work counts as shown beside it until it’s handed in and graded.",
    "A score the teacher hasn’t shared yet isn’t in this grade, so the grade can change when it is.",
  ];
  return (
    <details className="group panel text-sm" data-testid="how-grade-works">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold text-navy [&::-webkit-details-marker]:hidden">
        How {w.your} grade is worked out
        <DetailsCaret />
      </summary>
      <div className="border-t border-slate-200 px-4 py-3">
        <ul className="list-disc space-y-1 pl-5 text-slate-700">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        {letters && <LetterScale letters={letters} className="mt-3" />}
      </div>
    </details>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="empty-state px-5 py-6 text-sm" data-testid="grades-empty">
      {children}
    </p>
  );
}
