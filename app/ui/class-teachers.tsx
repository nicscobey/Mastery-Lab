"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Caret } from "@/app/ui/caret";
import { PopUp } from "@/app/ui/pop-up";
import { ToastProvider, useToast } from "@/app/ui/toast";
import { lastDayText, matchingTeachers, roleNames, type ClassTeacher, type StaffRole } from "@/lib/class-staff";
import { addClassTeacher, changeClassTeacher, handOverClass, leaveClass, removeClassTeacher, type StaffChoices, type StaffResult } from "@/lib/class-staff-actions";
import { periodsSentence } from "@/lib/class-units";

// Class settings › Teachers (docs/co-teachers-design.md §2): who teaches the
// class and who helps in it. The main teacher adds and changes people; the
// others see the list.

type Period = { id: string; label: string };
/** `email`: only when more than one teacher has the name. */
type Person = { id: string; name: string; email: string | null };

/** What each role can do, as the table shows it. */
const CAN: [what: string, main: boolean, co: boolean | string, helper: boolean][] = [
  ["See students, their work and grades", true, true, true],
  ["Grade, write feedback and excuse work", true, true, true],
  ["Watch a test and give more time", true, true, true],
  ["Show scores to students", true, true, false],
  ["Make and assign work, and set due dates", true, true, false],
  ["Post class news", true, true, false],
  ["Change class settings, like weights", true, "If they teach every period", false],
  ["Add or remove teachers, or archive the class", true, false, false],
];

export function ClassTeachers({
  courseId,
  teachers,
  periods,
  people,
}: {
  courseId: string;
  teachers: ClassTeacher[];
  periods: Period[];
  /** The school's other teachers, for the main teacher to add; null for everyone else. */
  people: Person[] | null;
}) {
  return (
    <ToastProvider>
      <Teachers courseId={courseId} teachers={teachers} periods={periods} people={people} />
    </ToastProvider>
  );
}

function Teachers({ courseId, teachers, periods, people }: Parameters<typeof ClassTeachers>[0]) {
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<ClassTeacher | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [showRoles, setShowRoles] = useState(false);
  const rolesId = useId();
  const labels = (t: ClassTeacher) => (t.allPeriods ? "All periods" : periodsSentence(periods.filter((p) => t.periodIds.includes(p.id)).map((p) => p.label)));
  const me = teachers.find((t) => t.you);
  const main = teachers.find((t) => t.role === "main");
  return (
    <Card
      title="Teachers"
      action={
        people ? (
          <button type="button" className={smallPrimaryButtonClass} onClick={() => setAdding(true)}>
            Add a teacher
          </button>
        ) : (
          // The teacher who made the class stays on it.
          me?.staffId && (
            <button type="button" className={smallSecondaryButtonClass} onClick={() => setLeaving(true)}>
              Leave this class
            </button>
          )
        )
      }
    >
      <div className="overflow-x-auto" data-testid="class-teachers">
        <table className="site-table w-full min-w-[720px] text-sm">
          <caption className="sr-only">Who teaches this class</caption>
          <thead>
            <tr>
              {["Name", "Role", "Periods", "Until", "Students see their name"].map((h) => (
                <th key={h} scope="col" className="px-3 py-2 text-left">
                  {h}
                </th>
              ))}
              {people && (
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">Change</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {teachers.map((t) => (
              <tr key={t.teacherId}>
                <th scope="row" className="px-3 py-2.5 text-left font-semibold">
                  {t.name}
                  {t.you && <span className="block font-normal text-slate-600">You</span>}
                </th>
                <td className="px-3 py-2.5">{roleNames[t.role]}</td>
                <td className="px-3 py-2.5">{labels(t)}</td>
                <td className="px-3 py-2.5">
                  {t.role === "main" ? "" : t.lastDay ? (t.ended ? `Ended ${lastDayText(t.lastDay)}` : lastDayText(t.lastDay)) : "All year"}
                </td>
                <td className="px-3 py-2.5">{t.showName ? "Yes" : "No"}</td>
                {people && (
                  <td className="px-3 py-2.5 text-right">
                    {!t.you && (
                      <button type="button" className={smallSecondaryButtonClass} aria-label={`Change ${t.name}`} onClick={() => setChanging(t)}>
                        Change
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-itemline">
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-sm font-semibold text-navy"
          aria-expanded={showRoles}
          aria-controls={rolesId}
          onClick={() => setShowRoles(!showRoles)}
        >
          What each role can do
          <Caret open={showRoles} />
        </button>
        <div id={rolesId} hidden={!showRoles} className="overflow-x-auto border-t border-itemline">
          <table className="site-table w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                {["What they can do", roleNames.main, roleNames.co_teacher, roleNames.helper].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CAN.map(([what, ...can]) => (
                <tr key={what}>
                  <th scope="row" className="px-3 py-2.5 text-left font-semibold">
                    {what}
                  </th>
                  {can.map((c, i) => (
                    <td key={i} className="px-3 py-2.5">
                      {c === true ? "Yes" : c === false ? "No" : c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {adding && people && <AddTeacher courseId={courseId} periods={periods} people={people} onClose={() => setAdding(false)} />}
      {changing && <ChangeTeacher key={changing.teacherId} courseId={courseId} teacher={changing} periods={periods} onClose={() => setChanging(null)} />}
      {leaving && <LeaveClass courseId={courseId} main={main?.name ?? "the main teacher"} onClose={() => setLeaving(false)} />}
    </Card>
  );
}

/** "Leave this class", here and on My Classes. */
export function LeaveClass({ courseId, className, main, onClose }: { courseId: string; className?: string; main: string; onClose: () => void }) {
  const { busy, error, run } = useSaving();
  return (
    <PopUp
      title={className ? `Leave ${className}?` : "Leave this class?"}
      size="question"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Stay
          </button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run(() => leaveClass(courseId), onClose)}>
            Leave the class
          </button>
        </>
      }
    >
      <p>You won&rsquo;t be able to open it any more. Your work, scores and feedback stay in it. {main} can add you again.</p>
      <Problem text={error} />
    </PopUp>
  );
}

function useSaving() {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (act: () => Promise<StaffResult>, done: () => void) =>
    start(async () => {
      setError(null);
      const r = await act();
      if (r?.error) setError(r.error);
      else done();
    });
  return { busy, error, run };
}

const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="mt-4 font-semibold text-red-800">
      {text}
    </p>
  ) : null;

/** The choices both pop-ups share. */
type Draft = { role: StaffChoices["role"]; periodIds: string[]; until: "year" | "date"; lastDay: string; showName: boolean };

const toChoices = (d: Draft, periods: Period[]): StaffChoices => ({
  role: d.role,
  // Every period means every period, including ones added later.
  periodIds: periods.every((p) => d.periodIds.includes(p.id)) ? null : d.periodIds,
  lastDay: d.until === "date" ? d.lastDay : null,
  showName: d.showName,
});
const missing = (d: Draft) => (d.periodIds.length === 0 ? "Choose at least one period." : d.until === "date" && !d.lastDay ? "Choose the last day." : null);

function Section({ title, first = false, children }: { title: string; first?: boolean; children: React.ReactNode }) {
  return (
    <fieldset className={first ? "" : "mt-5 border-t border-itemline pt-4"}>
      <legend className="sr-only">{title}</legend>
      <p className="text-base font-bold text-navy" aria-hidden="true">
        {title}
      </p>
      <div className="mt-2">{children}</div>
    </fieldset>
  );
}

function Choices({ draft, setDraft, periods, firstSection = false }: { draft: Draft; setDraft: (d: Draft) => void; periods: Period[]; firstSection?: boolean }) {
  const id = useId();
  const roles: [Draft["role"], string][] = [
    ["co_teacher", "Does everything you do, except add teachers or archive the class."],
    ["helper", "Sees students and grades their work. Can’t change work, dates or settings."],
  ];
  const some = draft.periodIds.length > 0 && draft.periodIds.length < periods.length;
  return (
    <>
      <Section title="Role" first={firstSection}>
        <div className="space-y-2.5">
          {roles.map(([role, text]) => (
            <label key={role} className="flex items-start gap-2.5">
              <input
                type="radio"
                name={`${id}-role`}
                className="mt-0.5 size-4 accent-brand-600"
                checked={draft.role === role}
                onChange={() => setDraft({ ...draft, role })}
              />
              <span>
                <span className="font-semibold">{roleNames[role]}</span>
                <span className="block text-slate-600">{text}</span>
              </span>
            </label>
          ))}
        </div>
      </Section>
      <Section title="Periods">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {periods.map((p) => (
            <label key={p.id} className="flex min-h-8 items-center gap-2.5">
              <input
                type="checkbox"
                className="size-4 accent-brand-600"
                checked={draft.periodIds.includes(p.id)}
                onChange={(e) => setDraft({ ...draft, periodIds: e.target.checked ? [...draft.periodIds, p.id] : draft.periodIds.filter((x) => x !== p.id) })}
              />
              {p.label}
            </label>
          ))}
        </div>
        {some && draft.role === "co_teacher" && (
          <p className="mt-3 rounded-lg border border-box px-3 py-2 text-slate-700">
            Periods share the same units and questions, so a change to those shows in every period. Class settings stay with you.
          </p>
        )}
      </Section>
      <Section title="How long">
        <div className="flex flex-wrap items-center gap-3">
          <select
            className="box-input w-48 px-2"
            aria-label="How long"
            value={draft.until}
            onChange={(e) => setDraft({ ...draft, until: e.target.value === "date" ? "date" : "year" })}
          >
            <option value="year">All year</option>
            <option value="date">Until a date</option>
          </select>
          {draft.until === "date" && (
            <>
              <input
                type="date"
                className="box-input px-2"
                aria-label="Last day"
                value={draft.lastDay}
                onChange={(e) => setDraft({ ...draft, lastDay: e.target.value })}
              />
              <span className="text-slate-600">Good for a long-term substitute.</span>
            </>
          )}
        </div>
      </Section>
      <div className="mt-5 border-t border-itemline pt-4">
        <label className="flex min-h-8 items-center gap-2.5">
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            checked={draft.showName}
            onChange={(e) => setDraft({ ...draft, showName: e.target.checked })}
          />
          Students and observers see their name
        </label>
      </div>
    </>
  );
}

function AddTeacher({ courseId, periods, people, onClose }: { courseId: string; periods: Period[]; people: Person[]; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [who, setWho] = useState<Person | null>(null);
  const [draft, setDraft] = useState<Draft>({ role: "co_teacher", periodIds: periods.map((p) => p.id), until: "year", lastDay: "", showName: true });
  const { busy, error, run } = useSaving();
  const toast = useToast();
  const id = useId();
  const found = matchingTeachers(people, typed);
  const wait = who ? missing(draft) : null;
  return (
    <PopUp
      title="Add a teacher"
      testId="add-teacher"
      onClose={onClose}
      strip={
        <>
          {wait && <p className="mr-auto text-sm text-slate-700">{wait}</p>}
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={!who || wait !== null || busy}
            onClick={() =>
              who &&
              run(
                () => addClassTeacher(courseId, who.id, toChoices(draft, periods)),
                () => {
                  toast({ message: `Added ${who.name}.` });
                  onClose();
                },
              )
            }
          >
            {who ? `Add ${who.name}` : "Add"}
          </button>
        </>
      }
    >
      {who ? (
        <>
          <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-box px-3 py-2">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="text-base font-bold text-navy">{who.name}</p>
              {who.email && <p className="text-slate-600">{who.email}</p>}
            </div>
            <button type="button" className={smallSecondaryButtonClass} onClick={() => setWho(null)}>
              Pick someone else
            </button>
          </div>
          <Choices draft={draft} setDraft={setDraft} periods={periods} firstSection />
        </>
      ) : (
        <>
          <label className="block font-semibold" htmlFor={id}>
            Name
          </label>
          <input id={id} className={inputClass} value={typed} autoComplete="off" placeholder="Type a name" onChange={(e) => setTyped(e.target.value)} />
          {found.length > 0 && (
            <ul className="panel mt-2 max-h-72 divide-y divide-slate-200 overflow-y-auto" aria-label="Teachers at your school">
              {found.map((p) => (
                <li key={p.id}>
                  <button type="button" className="flex min-h-11 w-full flex-col justify-center px-3 py-2 text-left hover:bg-gray [overflow-wrap:anywhere]" onClick={() => setWho(p)}>
                    <span className="font-semibold">{p.name}</span>
                    {p.email && <span className="text-slate-600">{p.email}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p role="status" className="mt-2">
            {found.length === 0 && (typed.trim() ? "No teacher at your school has that name." : "No other teachers at your school yet.")}
          </p>
          <p className="mt-3 text-slate-600">Can&rsquo;t find someone? The school office adds new teachers and aides.</p>
        </>
      )}
      <Problem text={error} />
    </PopUp>
  );
}

function ChangeTeacher({ courseId, teacher: t, periods, onClose }: { courseId: string; teacher: ClassTeacher; periods: Period[]; onClose: () => void }) {
  const first: Draft = {
    role: (t.role === "helper" ? "helper" : "co_teacher") satisfies StaffRole,
    periodIds: t.allPeriods ? periods.map((p) => p.id) : t.periodIds.filter((id) => periods.some((p) => p.id === id)),
    until: t.lastDay ? "date" : "year",
    lastDay: t.lastDay ?? "",
    showName: t.showName,
  };
  const [draft, setDraft] = useState(first);
  const [asking, setAsking] = useState<"main" | "remove" | null>(null);
  const { busy, error, run } = useSaving();
  const toast = useToast();
  const same = JSON.stringify(toChoices(draft, periods)) === JSON.stringify(toChoices(first, periods));
  const wait = missing(draft);
  const finish = (message: string) => () => {
    toast({ message });
    onClose();
  };
  return (
    <PopUp
      title={t.name}
      testId="change-teacher"
      onClose={onClose}
      strip={
        t.staffId && (
          <>
            {wait && <p className="mr-auto text-sm text-slate-700">{wait}</p>}
            <button type="button" className={secondaryButtonClass} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={same || wait !== null || busy}
              onClick={() => run(() => changeClassTeacher(t.staffId!, toChoices(draft, periods)), finish(`Saved ${t.name}’s changes.`))}
            >
              Save
            </button>
          </>
        )
      }
    >
      {t.staffId ? (
        <Choices draft={draft} setDraft={setDraft} periods={periods} firstSection />
      ) : (
        <p>
          {t.name} made this class and is a co-teacher in it now. They stay on the class: its work and files are kept in their name.
        </p>
      )}
      <Section title="More">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryButtonClass} disabled={t.ended} onClick={() => setAsking("main")}>
            Make {t.name} the main teacher
          </button>
          {t.staffId && (
            <button type="button" className="btn btn-remove" onClick={() => setAsking("remove")}>
              Remove from this class
            </button>
          )}
        </div>
        {asking && (
          <div className="mt-3 rounded-lg border border-box px-4 py-3" role="group" aria-label={asking === "main" ? "Hand over the class" : "Remove from this class"}>
            <p className="font-semibold">{asking === "main" ? `Hand this class to ${t.name}?` : `Remove ${t.name}?`}</p>
            <p className="mt-1 text-slate-700">
              {asking === "main"
                ? `You become a co-teacher. Only ${t.name} could hand it back.`
                : `${t.name} can’t open this class any more. The work, scores and feedback from ${t.name} stay. You can add ${t.name} again.`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {asking === "main" ? (
                <button
                  type="button"
                  className={smallPrimaryButtonClass}
                  disabled={busy}
                  onClick={() => run(() => handOverClass(courseId, t.teacherId), finish(`${t.name} is the main teacher now.`))}
                >
                  Hand over the class
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  disabled={busy}
                  onClick={() => run(() => removeClassTeacher(t.staffId!), finish(`Removed ${t.name}.`))}
                >
                  Remove {t.name}
                </button>
              )}
              <button type="button" className={smallSecondaryButtonClass} onClick={() => setAsking(null)}>
                {asking === "main" ? "Keep it" : "Go back"}
              </button>
            </div>
          </div>
        )}
      </Section>
      <Problem text={error} />
    </PopUp>
  );
}
