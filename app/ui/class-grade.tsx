import Link from "next/link";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { LetterScale } from "@/app/ui/letter-scale";
import { SemesterChips } from "@/app/ui/semester-chips";
import { RichContent } from "@/app/ui/rich-content";
import { ProgressBar } from "@/app/ui/progress-bar";
import { assignmentPath, KindLabel, ROW_LINK } from "@/app/ui/student-work";
import { gradeText, itemGrade, itemWords, type CategoryGrade, type ClassGrade, type ClassGradeItem } from "@/lib/class-grade";
import { dropLines } from "@/lib/drop-lowest";
import type { StudentClassGrade } from "@/lib/class-grade-data";
import { savedText } from "@/lib/semester-close";
import { dayText, hasStarted, rulesText, termName, termsOf, type Term } from "@/lib/semesters";
import { labPageHref } from "@/lib/labs/registry";
import { classGradesPath, classSettingsPath, studentHandInPath, studentTestPath, studentVideoPath } from "@/lib/paths";

// The class grade (docs/class-grade-design.md): the student's Grades page,
// and the same breakdown on the teacher's page for one student.

const points = (n: number) => String(Math.round(n * 100) / 100);
const plural = (n: number, word: string, say: (n: number) => string = String) => `${say(n)} ${word}${n === 1 ? "" : "s"}`;

/** Each category: its weight, average and how many items are in it. */
function Categories({ categories, weighted }: { categories: CategoryGrade[]; weighted: boolean }) {
  return (
    <ul className="divide-y divide-slate-100">
      {categories.map((c) => (
        <li key={c.id} className="px-5 py-3.5" data-testid="grade-category">
          <div className="flex items-baseline justify-between gap-4">
            <p className="min-w-0 text-sm">
              <span className="font-medium text-slate-900">{c.name}</span>
              {weighted && <span className="text-slate-600"> · {points(c.weight)}% of the grade</span>}
            </p>
            {c.average !== null && <p className="font-semibold tabular-nums text-slate-900">{gradeText(c.average)}</p>}
          </div>
          {c.average === null ? (
            <p className="mt-1 text-sm text-slate-500">Nothing graded yet, so it doesn&rsquo;t count yet.</p>
          ) : (
            <>
              <div className="mt-2">
                <ProgressBar value={c.average} label={`${c.name} average`} />
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {points(c.earned)} of {plural(c.possible, "point", points)}, from {plural(c.counted, "graded item")}
                {c.dropped > 0 && `, with ${plural(c.dropped, "score")} dropped`}
                {c.extra > 0 && `, with ${plural(c.extra, "extra credit point", points)}`}
              </p>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** How the number is worked out, in words. */
function HowItWorks({ g }: { g: StudentClassGrade }) {
  const { weighted, categories, letters } = g.setup;
  const lines = [
    "Work counts as soon as it’s graded and your teacher has shared the score. Practice counts once it’s due, or sooner if you’re proficient in every skill. You earn part credit on the way to Proficient.",
    categories.length === 0
      ? "Your grade is the points you’ve earned out of the points possible, so bigger items count more."
      : weighted
        ? "In each category, your score is the points you’ve earned out of the points possible, so bigger items count more. Then each category counts for its share of the grade."
        : "Your grade is the points you’ve earned out of the points possible, so bigger items count more. The categories only group the items.",
    ...(weighted && categories.length > 0
      ? ["A category with nothing graded yet is left out, and the others share its part until something is graded."]
      : []),
    ...dropLines(categories).map((l) => `${l} STEMwise leaves out what hurts the category most, and that can change as new scores come in.`),
    ...(g.term && g.terms ? [
          `${g.terms.quarters ? "Each quarter and semester" : "Each semester"} has its own grade. Work counts in the ${g.terms.quarters ? "quarter" : "semester"} it’s due in, even if you get extra days. Semester 1 ends ${dayText(g.terms.s1EndsOn)}.`,
          ...rulesText(g.terms.rules).slice(1),
        ] : []),
    "Missing work counts as shown beside it until you hand it in and it’s graded.",
    "A score your teacher hasn’t shared yet isn’t in the grade you see, so your grade can change when it is.",
  ];
  return (
    <details className="order-4 panel px-5 py-3 text-sm" data-testid="how-grade-works">
      <summary className="cursor-pointer font-medium text-brand-700 hover:text-brand-800">How your grade is worked out</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {letters && <LetterScale letters={letters} className="mt-3" />}
    </details>
  );
}

function itemHref(i: ClassGradeItem): string {
  if (i.kind === "lab") return labPageHref(i.labId!, i.itemId);
  if (i.kind === "test") return studentTestPath(i.itemId);
  if (i.kind === "video") return studentVideoPath(i.itemId);
  if (i.kind === "handin") return studentHandInPath(i.itemId);
  return assignmentPath(i.itemId);
}

const TONE = { grade: "text-slate-900", missing: "text-red-800", late: "words-late", waiting: "font-medium text-slate-600" };

function ItemRow({ item, g }: { item: ClassGradeItem; g: StudentClassGrade }) {
  const hasCategories = g.setup.categories.length > 0;
  const category = g.setup.categories.find((c) => c.id === item.categoryId);
  const dropped = g.grade.dropped.includes(item.activityId);
  const words = itemWords(item, !hasCategories || !!category, dropped ? (category?.name ?? null) : null);
  const showPoints = item.earned !== null && item.possible !== null && item.possible > 0 && !item.change && item.status !== "missing" && item.status !== "excused";
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-slate-50" data-testid="grade-item">
      <KindLabel kind={item.kind} testKind={item.testKind ?? undefined} />
      <div className="min-w-0 flex-1 basis-32">
        {/* Work from a period they've left can't be opened. */}
        {g.periodIds.includes(item.periodId) ? (
          <Link href={itemHref(item)} className={ROW_LINK}>
            {item.title}
          </Link>
        ) : (
          <span className="block truncate font-medium text-slate-900">{item.title}</span>
        )}
        <p className="mt-0.5 text-sm text-slate-500">
          {category?.name}
          {item.dueAt && (
            <>
              {category && " · "}
              {item.kind === "test" ? "closes" : "due"} <LocalTime value={item.dueAt} monthDay />
            </>
          )}
          {!showPoints && item.points > 0 && `${category || item.dueAt ? " · " : ""}${plural(item.points, "point", points)}`}
        </p>
        {words.note && <p className="mt-0.5 text-sm text-slate-600">{words.note}</p>}
        {item.note && (
          <div className="relative z-10 mt-1.5 w-fit max-w-full border-l-[3px] border-itemline pl-3 text-sm text-slate-900" data-testid="grade-item-note">
            <span className="font-semibold">Note from your teacher</span>
            <RichContent html={item.note} level="short" />
          </div>
        )}
      </div>
      <p className={`text-right text-sm font-semibold tabular-nums ${TONE[words.tone]}`}>
        {words.main}
        {showPoints && (
          <span className="font-normal text-slate-500">
            {" "}
            · {points(item.earned!)} / {points(item.possible!)}
          </span>
        )}
      </p>
    </li>
  );
}

/** "Semester 1: 88% B so far." beside a quarter's grade. */
function besideText(g: StudentClassGrade): string {
  const { term, grade } = g.beside!;
  return `${termName(term)}: ${savedText(grade)}.`;
}

/** The grades a semester's (or year's) is put together from. */
function Parts({ parts }: { parts: NonNullable<ClassGrade["parts"]> }) {
  return (
    <>
      <ul className="divide-y divide-slate-100 text-sm" data-testid="grade-parts">
        {parts.map((p) => (
          <li key={p.name} className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-2.5">
            <span className="font-medium text-slate-900">
              {p.name} <span className="font-normal text-slate-600">· {p.share}%</span>
            </span>
            <span className="tabular-nums text-slate-900">{p.overall === null ? <span className="text-slate-600">No grade yet</span> : gradeText(p.overall)}</span>
          </li>
        ))}
      </ul>
      {parts.some((p) => p.overall === null) && <p className="border-t border-slate-100 px-5 py-2.5 text-sm text-slate-600">One with no grade yet is left out, and the others share its part.</p>}
    </>
  );
}

const CLOSED_TEXT = {
  saved: "This is your final grade. Work graded after it closed doesn’t change it.",
  waiting: "Your teacher hasn’t shared this yet: a score in your final grade isn’t shared.",
  none: "It closed before you had a grade in it.",
};

/** The student's Grades page, under the class header. */
export function MyGrades({ g, courseId }: { g: StudentClassGrade; courseId: string }) {
  if (!g.currentYear) {
    return <Empty>Grades show the current school year only. This class is from an earlier year.</Empty>;
  }
  // The other semester is one tap away, once there's something in it.
  const chips = g.term && (g.elsewhere > 0 || g.term !== g.terms!.current) && (
    <SemesterChips terms={termsOf(g.terms)} selected={g.term} hrefFor={(t) => classGradesPath(courseId, { semester: t })} />
  );
  if (g.items.length === 0 && g.term && g.elsewhere > 0) {
    return (
      <div className="space-y-4">
        {chips}
        <Empty>Nothing in {termName(g.term)} counts for a grade yet.</Empty>
      </div>
    );
  }
  if (g.items.length === 0) {
    return <Empty>No graded work yet. Your grades will show here once your teacher assigns something that counts.</Empty>;
  }
  const { overall, letter, counted, categories } = g.grade;
  const missing = g.items.filter((i) => i.status === "missing");
  const rest = g.items.filter((i) => i.status !== "missing");
  const waiting = g.items.filter((i) => i.status === "score_hidden" || i.status === "score_pending" || i.status === "late_score_pending").length;
  const grid = (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      {/* On a phone: the grade, Missing work, then the categories and the rest. */}
      <div className="contents lg:block lg:space-y-6">
        <section aria-labelledby="class-grade" className="order-1 panel overflow-hidden" data-testid="my-class-grade">
          <h2 id="class-grade" className="bar px-5 py-3 text-xl font-bold">
            {g.closed ? `${g.term ? `${termName(g.term)} grade` : "Class grade"} · Closed` : g.term ? `${termName(g.term)} grade so far` : "Class grade so far"}
          </h2>
          <div className="p-5">
          <p className={`font-semibold tracking-tight tabular-nums text-slate-900 ${overall === null ? "text-2xl" : "text-5xl"}`}>
            <span data-testid="class-grade-number">{overall !== null ? gradeText(overall) : g.closed === "waiting" ? "Not shared yet" : g.closed ? "No grade" : "No grade yet"}</span>
            {letter && (
              <span className="ml-4" data-testid="class-grade-letter">
                {letter}
              </span>
            )}
          </p>
          <p className="mt-2 text-sm text-slate-600">
            {g.closed ? CLOSED_TEXT[g.closed] : overall === null ? "Your grade starts as soon as your first score is in and your teacher has shared it." : `From ${plural(counted, "graded item")}.`}
            {g.term && !hasStarted(g.terms!, g.term) && ` ${termName(g.term)} hasn’t started: this work counts there, not in ${termName(g.terms!.current)}.`}
            {g.beside && ` ${besideText(g)}`}
            {!g.closed && waiting > 0 && ` ${waiting === 1 ? "1 item you handed in isn’t" : `${waiting} items you handed in aren’t`} in it yet.`}
          </p>
          </div>
        </section>
        {categories.length > 0 && !(g.closed && g.closed !== "saved") && (
          <Card title="Categories" className="order-3">
            <Categories categories={categories} weighted={g.setup.weighted} />
          </Card>
        )}
        {g.grade.parts && g.closed !== "waiting" && (
          <Card title="What it’s made of" className="order-3">
            <Parts parts={g.grade.parts} />
          </Card>
        )}
        <HowItWorks g={g} />
      </div>
      <div className="contents lg:block lg:space-y-6">
        {missing.length > 0 && (
          <Card title={`Missing (${missing.length})`} description="Open one to see if you can still hand it in." className="order-2">
            <ul className="divide-y divide-slate-100" data-testid="missing-items">
              {missing.map((i) => (
                <ItemRow key={i.itemId} item={i} g={g} />
              ))}
            </ul>
          </Card>
        )}
        {rest.length > 0 && (
          <Card title="Graded work" description="Newest first." className="order-5">
            <ul className="divide-y divide-slate-100" data-testid="graded-items">
              {rest.map((i) => (
                <ItemRow key={i.itemId} item={i} g={g} />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
  return chips ? (
    <div className="space-y-4">
      {chips}
      {grid}
    </div>
  ) : (
    grid
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="empty-state px-5 py-6 text-sm" data-testid="grades-empty">
      {children}
    </p>
  );
}

/** One student's class grade, for the teacher: the number the student sees too, and the categories. */
export function StudentGradeSummary({ g, courseId, semesterHref }: { g: StudentClassGrade; courseId: string; semesterHref: (t: Term) => string }) {
  if (!g.currentYear) return null;
  const { overall, letter, counted, categories } = g.grade;
  const notShared = g.items.filter((i) => !i.released && itemGrade(i) !== null).length;
  const uncounted = g.setup.categories.length === 0 ? 0 : g.items.filter((i) => i.categoryId === null && i.released && itemGrade(i) !== null).length;
  return (
    <section
      aria-labelledby="class-grade"
      className="scroll-mt-6 overflow-hidden panel"
      data-testid="student-class-grade"
    >
      <header className="bar flex flex-wrap items-start justify-between gap-3 px-5 py-3">
        <div>
          <h2 id="class-grade" className="text-xl font-bold">
            {g.term ? `${termName(g.term)} grade` : "Class grade"}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {g.closed ? (overall === null ? "Closed, with no grade." : "Closed: this is the grade saved then.") : overall === null ? "Nothing is graded and shared yet." : `All units, from ${plural(counted, "graded item")}.`}
          </p>
          {notShared > 0 && (
            <p className="mt-0.5 text-sm text-slate-600" data-testid="not-shared">
              {g.closed
                ? `The student may not see this grade until you share ${plural(notShared, "more score")}.`
                : `${plural(notShared, "score")} ${notShared === 1 ? "isn’t" : "aren’t"} in it: not shared with the student yet.`}
            </p>
          )}
          {uncounted > 0 && (
            <p className="mt-0.5 text-sm text-slate-600">
              {plural(uncounted, "graded item")} {uncounted === 1 ? "isn’t" : "aren’t"} counted: no category.{" "}
              <Link href={classGradesPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                Pick one in Grades
              </Link>
            </p>
          )}
        </div>
        {g.term && <SemesterChips terms={termsOf(g.terms)} selected={g.term} hrefFor={semesterHref} />}
        <p className="text-3xl font-semibold tabular-nums text-slate-900">{overall === null ? "—" : gradeText(overall)}
          {letter && <span className="ml-3" data-testid="letter">{letter}</span>}
        </p>
      </header>
      {g.beside && <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-700">{besideText(g)}</p>}
      {g.grade.parts && (
        <div className="border-t border-slate-100">
          <Parts parts={g.grade.parts} />
        </div>
      )}
      {categories.length > 0 && (
        <div className="border-t border-slate-100">
          <Categories categories={categories} weighted={g.setup.weighted} />
        </div>
      )}
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        {categories.length === 0
          ? "Points earned out of points possible. "
          : g.setup.weighted
            ? "In each category, points earned out of points possible. One with nothing graded yet is left out. "
            : "Points earned out of points possible; categories only group the items. "}
        <Link href={classSettingsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
          Change in Settings
        </Link>
      </p>
    </section>
  );
}
