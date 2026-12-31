import Link from "next/link";
import { Card } from "@/app/ui/card";
import { DateRow, Objectives, OverviewColumns, Resources, Study, TeacherCard, UnitCard } from "@/app/ui/class-overview";
import { ContactForm } from "@/app/ui/contact-form";
import { CourseDateButton } from "@/app/ui/course-date-form";
import { DateTile, PeriodDays } from "@/app/ui/key-date";
import { UnitDescription } from "@/app/ui/unit-description";
import type { ClassPeriod } from "@/lib/class-content";
import type { OverviewSetup, SetupDate } from "@/lib/class-overview";
import { classSyllabusPath, classUnitsPath, labActivityPath, resourcePath, testPath } from "@/lib/paths";
import { shownKind } from "@/lib/lessons/kind";

// The teacher's Overview tab (docs/class-overview-design.md): the page their
// students and observers open, panel by panel. What isn't in STEMwise already is
// typed here; under each panel, where the rest comes from.

const linkClass = "font-semibold text-brand-700 underline underline-offset-2";

const From = ({ children }: { children: React.ReactNode }) => <p className="border-t border-slate-200 bg-slate-50 px-5 py-2 text-sm text-slate-600">{children}</p>;

export function TeacherOverview({ courseId, own, setup, periods }: { courseId: string; /** They made the class. */ own: boolean; setup: OverviewSetup; periods: ClassPeriod[] }) {
  const { unit } = setup;
  const units = (
    <Link href={classUnitsPath(courseId)} className={linkClass}>
      Units
    </Link>
  );
  const open = periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label, day: setup.dayOf[p.id] ?? null }));
  return (
    <OverviewColumns
      main={
        <>
          {unit ? (
            <>
              <UnitCard unit={unit} description={<UnitDescription key={unit.id} courseId={courseId} unitId={unit.id} html={unit.overviewHtml} />}>
                {!unit.shown && (
                  <p className="font-semibold text-slate-900" data-testid="unit-hidden-note">
                    This unit is hidden, so students and observers don&rsquo;t see it, its dates or its skills yet. Show it on {units}.
                  </p>
                )}
              </UnitCard>
              <Card
                title="Key dates"
                action={open.length > 0 ? <CourseDateButton courseId={courseId} unit={{ id: unit.id, title: unit.title }} periods={open} /> : undefined}
              >
                {setup.dates.length === 0 ? (
                  <p className="px-5 py-4 text-sm text-slate-600">No quizzes, tests, lessons or labs assigned in this unit yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-200" data-testid="key-dates">
                    {setup.dates.map((d) => (
                      <SetupDateRow key={`${d.kind}:${d.id}`} d={d} courseId={courseId} unit={unit} periods={open} />
                    ))}
                  </ul>
                )}
                <From>
                  Quizzes, tests and labs in this unit show up by themselves. Each student sees only their own period&rsquo;s date, so there&rsquo;s no Day A and Day B to sort out. Add a date only
                  for something that isn&rsquo;t in STEMwise.
                </From>
              </Card>
              <Objectives objectives={setup.objectives} description="By the end of this unit, students can:">
                <From>These are the skills in this unit. Each student also sees their own level. Change them on {units}.</From>
              </Objectives>
              <Study items={setup.study} description="Practice that doesn’t count toward the grade, and readings." hrefOf={() => null}>
                <From>All the ungraded practice and shown readings in this unit. Add or hide them on {units}.</From>
              </Study>
            </>
          ) : (
            <Card title="Current unit">
              <p className="px-5 py-4 text-sm text-slate-700" data-testid="no-current-unit">
                No unit is marked as current, so this page has no unit, dates or skills to show. On {units}, open a unit&rsquo;s menu and choose <strong>Mark as current</strong>.
              </p>
            </Card>
          )}
        </>
      }
      side={
        <>
          <ContactForm courseId={courseId} contact={setup.contact} everywhere={setup.everywhere ?? true} ownDetails={setup.ownDetails} own={own} />
          {(setup.main || setup.others.length > 0) && <TeacherCard contact={setup.main ?? setup.contact} others={setup.others} title="Who students see" />}
          <Resources syllabusHref={setup.hasSyllabus ? classSyllabusPath(courseId) : null} items={setup.pinned.map((r) => ({ title: r.title, href: resourcePath(courseId, r.id) }))}>
            <From>
              {setup.hasSyllabus ? "Your syllabus, and the resources you pinned." : "Your syllabus, once you show it to students, and the resources you pin."}
            </From>
          </Resources>
        </>
      }
    />
  );
}

const WORD = { quiz: "Quiz", test: "Test", lab: "Lab", lesson: "Lesson", added: "Class date" } as const;

function SetupDateRow({ d, courseId, unit, periods }: { d: SetupDate; courseId: string; unit: { id: string; title: string }; periods: { id: string; label: string; day: string | null }[] }) {
  const labelOf = new Map(periods.map((p) => [p.id, p.label]));
  const days = d.days.filter((x) => labelOf.has(x.classId)).map((x) => ({ at: x.at, on: x.on, period: labelOf.get(x.classId)! }));
  const first = [...days].sort((a, b) => (a.at ?? a.on ?? "").localeCompare(b.at ?? b.on ?? ""))[0];
  return (
    <DateRow
      tile={first ? <DateTile at={first.at} on={first.on} strong={d.kind === "quiz" || d.kind === "test"} /> : null}
      title={d.title}
      href={d.kind === "lab" ? labActivityPath(courseId, d.id) : d.kind === "added" ? undefined : testPath(courseId, d.id)}
      kind={shownKind(d)}
      word={WORD[shownKind(d)]}
      state={d.note || undefined}
      submitBy={d.submitBy}
      action={
        d.kind === "added" ? (
          <CourseDateButton
            courseId={courseId}
            unit={unit}
            periods={periods}
            date={{ id: d.id, title: d.title, note: d.note, days: Object.fromEntries(d.days.map((x) => [x.classId, x.on ?? ""])) }}
          />
        ) : undefined
      }
    >
      {days.length > 0 ? <PeriodDays days={days} /> : "No period has it"}
    </DateRow>
  );
}
