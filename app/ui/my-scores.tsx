"use client";

import { useState } from "react";
import Link from "next/link";
import { Caret } from "@/app/ui/caret";
import { KindIcon } from "@/app/ui/kind-tag";
import { LocalTime } from "@/app/ui/local-time";
import type { GradeWords } from "@/app/ui/my-grades";
import { ScoreComparison } from "@/app/ui/score-comparison";
import { ScoreSoFar } from "@/app/ui/score-so-far";
import { ScoreMissed } from "@/app/ui/score-missed";
import { ScoreRubric } from "@/app/ui/score-rubric";
import { gradeText, itemGrade, itemWords, type ClassGradeItem } from "@/lib/class-grade";
import type { StudentClassGrade } from "@/lib/student-class-grade";
import { aboutStudent, canCount, groupOf, isNew, scoreGroups, SORTS, typedIn, typedPoints, type ScoreSort } from "@/lib/what-if";
import { isLesson } from "@/lib/lessons/kind";

// All scores: missing, waiting, scored and still to come. Each row opens to
// the teacher's note, how the class did, and what the score counts for.

const points = (n: number) => String(Math.round(n * 100) / 100);
const TONE = { grade: "text-slate-900", missing: "text-red-800", late: "words-late", waiting: "font-medium text-slate-600" };
const KIND = { lesson: "lesson", practice: "practice", lab: "lab", test: "test", video: "video", handin: "hand-in" } as const;
const TEST_IDS: Record<string, string> = { missing: "missing-items", scored: "graded-items" };

export function MyScores({
  g,
  w,
  courseId,
  studentId,
  links,
  notes,
  category,
  setCategory,
  trying,
  typed,
  type,
}: {
  g: StudentClassGrade;
  w: GradeWords;
  courseId: string;
  studentId: string | null;
  links: Record<string, string>;
  notes: Record<string, React.ReactNode>;
  category: string | null;
  setCategory: (id: string | null) => void;
  trying: boolean;
  /** Pretend points as typed, by activity. */
  typed: Record<string, string>;
  type: (activityId: string, text: string) => void;
}) {
  const [sort, setSort] = useState<ScoreSort>("new");
  const [open, setOpen] = useState<string | null>(null);
  const [hidden, setHidden] = useState(g.hideComparisons);
  const groups = scoreGroups(g, category, sort, trying);
  const { categories } = g.setup;
  return (
    <section aria-labelledby="all-scores" className="panel overflow-hidden" data-testid="all-scores">
      <header className="bar flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2">
        <h2 id="all-scores" className="text-lg font-bold">
          All scores
        </h2>
        <div className="flex items-center gap-2 text-sm max-sm:w-full print:hidden">
          {categories.length > 0 && (
            <select aria-label="Show category" className="box-input min-w-0 px-2 max-sm:flex-1" value={category ?? ""} onChange={(e) => setCategory(e.target.value || null)}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <select aria-label="Sort by" className="box-input min-w-0 px-2 max-sm:flex-1" value={sort} onChange={(e) => setSort(e.target.value as ScoreSort)}>
            {SORTS.filter((s) => s.id !== "category" || categories.length > 0).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </header>
      {groups.length === 0 && <p className="px-4 py-4 text-sm text-slate-600">Nothing in this category yet.</p>}
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`scores-${group.id}`}>
          <h3 id={`scores-${group.id}`} className="border-b border-itemline bg-weekgray px-4 py-1.5 text-sm font-bold text-navy shadow-[inset_0_-2px_0_var(--color-greenline)]">
            {group.title} ({group.items.length})
          </h3>
          <ul className="divide-y divide-slate-200 border-b border-itemline" data-testid={TEST_IDS[group.id] ?? `${group.id}-items`}>
            {group.items.map((i) => (
              <Row
                key={i.itemId}
                i={i}
                g={g}
                w={w}
                note={notes[i.itemId]}
                open={open === i.itemId}
                toggle={() => setOpen(open === i.itemId ? null : i.itemId)}
                trying={trying}
                typed={typed[i.activityId] ?? ""}
                type={(text) => type(i.activityId, text)}
              >
                <Details i={i} g={g} w={w} courseId={courseId} studentId={studentId} href={links[i.itemId]} hidden={hidden} setHidden={setHidden} />
              </Row>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function rowWords(i: ClassGradeItem, g: StudentClassGrade, w: GradeWords) {
  const category = g.setup.categories.find((c) => c.id === i.categoryId);
  const words = itemWords(i, g.setup.categories.length === 0 || !!category, g.grade.dropped.includes(i.activityId) ? (category?.name ?? null) : null);
  // What the groups already say isn't said again on each row.
  const said = words.note === "Not due yet" || words.note === "Counts after it’s due" || words.note === "Not graded yet" || words.note === "Late";
  if (typedIn(i) && words.tone === "missing") return { ...words, category, tone: "grade" as const, note: aboutStudent("Entered by your teacher", w.observed) };
  return { ...words, category, note: words.note && !said ? aboutStudent(words.note, w.observed) : null };
}

function Row({
  i,
  g,
  w,
  note,
  open,
  toggle,
  trying,
  typed,
  type,
  children,
}: {
  i: ClassGradeItem;
  g: StudentClassGrade;
  w: GradeWords;
  note: React.ReactNode;
  open: boolean;
  toggle: () => void;
  trying: boolean;
  typed: string;
  type: (text: string) => void;
  children: React.ReactNode;
}) {
  const words = rowWords(i, g, w);
  const t = g.times.get(i.itemId);
  const grade = itemGrade(i);
  const late = i.status === "late" || i.status === "late_score_pending" || i.lateDeduction > 0;
  const earned = grade === null ? null : points((grade * i.points) / 100);
  const sub = i.soFar ? `${points(i.soFar.earned)} of ${points(i.soFar.possible)} so far` : i.points <= 0 || i.status === "excused" ? null : earned !== null ? `${earned} of ${points(i.points)}` : `${points(i.points)} point${i.points === 1 ? "" : "s"}`;
  const asInput = trying && !g.closed && canCount(g, i);
  return (
    <li data-testid="grade-item">
      <div className="flex items-center gap-3 px-4 py-2.5">
        <span title={i.kind === "test" ? (i.testKind ?? "test") : KIND[isLesson(i.labId) ? "lesson" : i.kind]}>
          <KindIcon kind={isLesson(i.labId) ? "lesson" : i.kind} className="size-5 text-navy" />
        </span>
        <button type="button" className="grid min-w-0 flex-1 items-center gap-x-4 text-left text-sm sm:grid-cols-[minmax(0,1fr)_13rem]" onClick={toggle} aria-expanded={open}>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-2">
              <span className="min-w-0 font-semibold text-slate-900 [overflow-wrap:anywhere]">{i.title}</span>
              {isNew(g, i) && <span className="rounded bg-navy px-1.5 text-xs font-semibold text-white">New</span>}
            </span>
            {words.category && <span className="block text-slate-600">{words.category.name}</span>}
            {words.note && <span className="block text-slate-700">{words.note}</span>}
          </span>
          <span className="text-slate-600">
            {i.dueAt && (
              <span className="block">
                Due <LocalTime value={i.dueAt} weekday />
              </span>
            )}
            {t?.handedAt ? (
              <span className={`block ${late ? "" : "max-sm:hidden"}`}>
                {late && <strong className="words-late">Late · </strong>}
                {i.kind === "practice" ? "Finished" : "Handed in"} <LocalTime value={t.handedAt} weekday />
              </span>
            ) : late ? (
              <strong className="words-late block">Late</strong>
            ) : null}
          </span>
        </button>
        {asInput ? (
          <span className="flex shrink-0 items-center gap-1.5 text-sm text-slate-600">
            <input
              className={`box-input w-16 px-2 text-right tabular-nums ${typed.trim() ? "border-[#7a5200] bg-[#fff0c2] font-semibold" : ""}`}
              inputMode="decimal"
              autoComplete="off"
              aria-label={`Pretend score for ${i.title}, out of ${points(i.points)}`}
              placeholder={earned ?? ""}
              value={typed}
              onChange={(e) => {
                const n = Number(e.target.value.replace(",", "."));
                type(n > i.points ? points(i.points) : e.target.value);
              }}
              onBlur={() => {
                // Letters and the like go, so the box only ever shows what's counted.
                if (typed.trim() && typedPoints(typed, i.points) === null) type("");
                else if (Number(typed) < 0) type("0");
              }}
            />
            <span className="min-w-11">of {points(i.points)}</span>
          </span>
        ) : (
          <>
            <span className="shrink-0 text-right text-sm tabular-nums sm:w-32">
              <span className={`block font-semibold ${TONE[words.tone]}`} data-testid="grade-item-score">
                {words.main}
              </span>
              {sub && <span className="block text-slate-600">{sub}</span>}
            </span>
            {/* The row's own button is the one keyboards and screen readers use. */}
            <button type="button" tabIndex={-1} aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg text-navy max-sm:-mr-2 print:hidden" onClick={toggle}>
              <Caret open={open} />
            </button>
          </>
        )}
      </div>
      {/* A note from the teacher shows without opening the row. */}
      {note && (
        <div className="mx-4 mb-3 border-l-[3px] border-itemline pl-3 text-sm text-slate-900 sm:ml-12" data-testid="grade-item-note">
          <span className="font-semibold">{w.observed ? "Note from the teacher" : "Note from your teacher"}</span>
          {note}
        </div>
      )}
      {open && <div className="space-y-3 border-t border-slate-200 bg-slate-50 px-4 py-4 text-sm sm:pl-12">{children}</div>}
    </li>
  );
}

function whyText(i: ClassGradeItem, g: StudentClassGrade, w: GradeWords): string | null {
  const t = g.times.get(i.itemId);
  switch (groupOf(i)) {
    case "missing":
      if (!t || i.status !== "missing") return null;
      if (!t.canHandIn) return "It can’t be handed in any more.";
      return t.most === null
        ? `${w.You} can still hand this in. ${w.observed ? "The" : "Your"} teacher decides what it earns.`
        : `${w.You} can still hand this in, for ${t.most < 100 ? `up to ${gradeText(t.most)} of the points` : "full points"}.`;
    case "waiting":
      // The score so far says it.
      if (i.soFar) return null;
      return i.status === "score_hidden"
        ? `This isn’t in ${w.your} grade until ${w.observed ? "the" : "your"} teacher shares the score.`
        : `${w.observed ? "The" : "Your"} teacher hasn’t scored this yet. It isn’t in ${w.your} grade until then.`;
    case "later":
      return g.toCome.includes(i) ? `This hasn’t opened yet, so it isn’t in ${w.your} grade.` : `This isn’t in ${w.your} grade yet.`;
    default:
      return null;
  }
}

function Details({
  i,
  g,
  w,
  courseId,
  studentId,
  href,
  hidden,
  setHidden,
}: {
  i: ClassGradeItem;
  g: StudentClassGrade;
  w: GradeWords;
  courseId: string;
  studentId: string | null;
  href: string | undefined;
  hidden: boolean;
  setHidden: (hide: boolean) => void;
}) {
  const why = whyText(i, g, w);
  const grade = itemGrade(i);
  const category = g.grade.categories.find((c) => c.id === i.categoryId);
  const counted = grade !== null && category && category.possible > 0 && !g.grade.dropped.includes(i.activityId);
  const kind = i.kind === "test" ? (i.testKind ?? "test") : KIND[isLesson(i.labId) ? "lesson" : i.kind];
  return (
    <>
      {i.soFar && <ScoreSoFar s={i.soFar} your={w.your} heading="h4" />}
      {why && <p className="text-slate-900">{why}</p>}
      {g.comparisons && groupOf(i) === "scored" && grade !== null && (
        <ScoreComparison courseId={courseId} activityId={i.activityId} studentId={studentId} score={grade} who={w.You} whose={w.your} hidden={hidden} setHidden={setHidden} />
      )}
      {i.kind === "test" && groupOf(i) === "scored" && i.status !== "excused" && (
        <ScoreMissed courseId={courseId} periodTestId={i.itemId} studentId={studentId} w={w} canOpen={!!href} />
      )}
      {i.kind === "handin" && groupOf(i) === "scored" && i.status !== "excused" && <ScoreRubric courseId={courseId} assignmentId={i.itemId} studentId={studentId} w={w} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-slate-600">
        {href && (
          <Link href={href} className="btn btn-small btn-plain print:hidden">
            Open the {kind}
          </Link>
        )}
        {counted && (
          <span>
            {points(i.points)} of the {points(category.possible)} points graded so far in {category.name}
          </span>
        )}
      </div>
    </>
  );
}
