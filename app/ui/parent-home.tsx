import Link from "next/link";
import { redirect } from "next/navigation";
import { LinkStudentForm } from "@/app/ui/link-student-form";
import { LocalTime } from "@/app/ui/local-time";
import { ObservedNews } from "@/app/ui/class-news/observed-news";
import { ObservedClasses } from "@/app/ui/observed-classes";
import { PageTop } from "@/app/ui/page-top";
import { getObservedGrades } from "@/lib/class-grade-data";
import { firstNameOf } from "@/lib/class-overview";
import { familyKindWord, getFamilyStudent, getLinkedStudents, type FamilyClass, type FamilyDueItem, type FamilySkill } from "@/lib/family";
import { familyStudentPath } from "@/lib/paths";

// "Your students": where an observer starts (docs/grades-page-design.md). An
// observer is anyone a student has linked: a parent, a guardian, a tutor. In
// the code and the database the role is still "parent" and the addresses
// /family. With one student it goes straight to them. Read-only; rendered
// inside a <Suspense> boundary.
export async function ParentHome() {
  const students = await getLinkedStudents();
  if (students.length === 1) redirect(familyStudentPath(students[0].id));
  const shown = (await Promise.all(students.map(async (s) => ({ ...s, view: await getFamilyStudent(s.id), grades: (await getObservedGrades(s.id)).grades })))).flatMap(({ view, ...s }) =>
    view ? [{ ...s, view }] : [],
  );
  const now = new Date().getTime();
  return (
    <div data-testid="parent-home">
      <PageTop>
        <h1 className="page-title">Your students</h1>
        <p className="mt-1 text-sm text-slate-600">
          {shown.length > 0 ? "What each student sees. You can look, not change anything." : "Add a student to see their classes, grades and what’s due. You can look, not change anything."}
        </p>
      </PageTop>
      {shown.length > 0 && <ObservedNews />}
      {shown.length > 0 && (
        <div className="my-4 grid items-start gap-4 lg:grid-cols-2">
          {shown.map(({ id, view, grades }) => (
            <section key={id} className="panel overflow-hidden" aria-label={view.name} data-testid="family-student">
              <header className="bar flex items-center justify-between gap-3 px-4 py-2">
                <h2 className="min-w-0 text-lg font-bold">{view.name}</h2>
                <Link href={familyStudentPath(id)} className="btn btn-small btn-plain">
                  Open {firstNameOf(view.name)}’s page
                </Link>
              </header>
              <ObservedClasses studentId={id} classes={view.classes} grades={grades} now={now} />
            </section>
          ))}
        </div>
      )}
      <AddStudent first={shown.length === 0} />
    </div>
  );
}

export function AddStudent({ first = false }: { first?: boolean }) {
  return (
    <section className="panel overflow-hidden" aria-labelledby="add-student">
      <h2 id="add-student" className="bar px-4 py-2 text-lg font-bold">
        {first ? "Add your student" : "Add another student"}
      </h2>
      <div className="px-4 py-4">
        <LinkStudentForm />
      </div>
    </section>
  );
}

export function DueList({ items }: { items: FamilyDueItem[] }) {
  return (
    <ul
      className="mt-2 divide-y divide-slate-100 text-sm"
      data-testid="family-due"
    >
      {items.map((d) => (
        <li
          key={`${d.kind}:${d.id}`}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2"
        >
          <span className="min-w-0">
            <span className="font-medium text-slate-900">{d.title}</span>
            <span className="text-slate-500">
              {" "}
              · {familyKindWord(d.kind)} · {d.className}
            </span>
          </span>
          <span className="shrink-0 text-slate-600">
            {d.excused ? (
              "Excused"
            ) : (
              <>
                {d.kind === "quiz" || d.kind === "test" ? "opens " : "due "}
                <LocalTime value={d.at} weekday />
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ClassSkills({
  cls,
  skills,
}: {
  cls: FamilyClass;
  skills: FamilySkill[];
}) {
  return (
    <section data-testid="family-class">
      <h3 className="font-semibold text-slate-900">
        {cls.course}{" "}
        <span className="font-normal text-slate-500">
          · {[cls.period, cls.teacher].filter(Boolean).join(" · ")}
        </span>
      </h3>
      {skills.length === 0 ? (
        <p className="mt-1 text-sm text-slate-600">No skills practiced yet.</p>
      ) : (
        <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {skills.map((s) => (
            <li
              key={s.skill}
              className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1"
            >
              <span className="min-w-0 text-slate-800">{s.skill}</span>
              <span
                className={
                  s.status === "proficient"
                    ? "shrink-0 font-medium text-accent-700"
                    : "shrink-0 text-slate-600"
                }
              >
                {s.status === "proficient" ? "Proficient" : "Developing"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
