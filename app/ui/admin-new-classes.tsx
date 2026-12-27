"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { formatSchoolYear } from "@/lib/school-year";
import { makeClasses } from "@/lib/school-years-actions";
import { EMPTY_ROW, classCount, fromMeetsValue, isBlank, meetsChoices, readPasted, rowProblems, type ClassRow, type Pasted, type Teacher } from "@/lib/school-years";

// Admin › Classes › New classes (docs/school-years-design.md §4): one line for
// each class, typed, pasted, or started from this year's list.

type Line = ClassRow & { key: number };
const field = inputClass.replace("mt-1 ", "");

export function NewClassesTable({ year, teachers, start, quarters, checking }: { year: string; teachers: Teacher[]; start: ClassRow[]; quarters: boolean; /** From last year's list, not made yet. */ checking: boolean }) {
  const id = useId();
  const router = useRouter();
  const ready = useInBrowser();
  const next = useRef(start.length + 3);
  const [lines, setLines] = useState<Line[]>(() => (start.length ? start : [EMPTY_ROW, EMPTY_ROW, EMPTY_ROW]).map((r, key) => ({ ...r, key })));
  const [pasting, setPasting] = useState(false);
  const [note, setNote] = useState<Pasted | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, go] = useTransition();
  const problems = rowProblems(lines);
  const count = lines.filter((l) => !isBlank(l)).length;
  const noTeacher = lines.filter((l) => !isBlank(l) && !l.teacherId).length;
  const set = (key: number, part: Partial<ClassRow>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...part } : l)));
  const add = (rows: ClassRow[]) => setLines((all) => [...all.filter((l) => !isBlank(l)), ...rows.map((r) => ({ ...r, key: next.current++ }))]);
  const make = () => {
    setChecked(true);
    setError(null);
    if (problems.size > 0) {
      document.getElementById(`${id}-${lines[[...problems.keys()][0]].key}-name`)?.focus();
      return;
    }
    go(async () => {
      const r = await reach(makeClasses(year, lines.map(({ name, teacherId, periods, meets, subject }) => ({ name, teacherId, periods, meets, subject }))));
      if (r.error) return setError(r.error);
      router.push(`/admin/classes?year=${year}&made=${r.data?.made ?? 0}`);
    });
  };

  return (
    <div className="space-y-4">
      {checking && (
        <Message kind="info">
          <p>
            <b>Check the list, then press the button at the bottom.</b> It’s last year’s classes, with no students and no work. Change a teacher, a period or a name, and remove what you don’t need. Teachers see nothing until then.
          </p>
        </Message>
      )}
      {note && (note.unknown.length > 0 || note.unread.length > 0) && (
        <Message kind="warn" role="status">
          {note.unknown.length > 0 && (
            <p>
              <b>We couldn’t match {note.unknown.length === 1 ? "one teacher" : `${note.unknown.length} teachers`}:</b> {note.unknown.join(", ")}. Choose them in the list, or leave “No teacher yet”.
            </p>
          )}
          {note.unread.length > 0 && <p>We didn’t understand when these meet, so they’re set to All year: {note.unread.join(", ")}.</p>}
        </Message>
      )}
      <div className="table-box">
        <table className="site-table w-full min-w-[46rem] text-sm" data-testid="new-classes">
          <thead>
            <tr>
              <th className="py-2 pr-2">Class name</th>
              <th className="px-2 py-2">Teacher</th>
              <th className="px-2 py-2">Periods</th>
              <th className="px-2 py-2">Meets</th>
              <th className="py-2 pl-2">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const problem = checked ? problems.get(i) : undefined;
              const at = `${id}-${l.key}`;
              const who = l.name.trim() || `line ${i + 1}`;
              return (
                <tr key={l.key} data-testid="new-class">
                  <td className="py-2 pr-2 align-top">
                    <input id={`${at}-name`} aria-label={`Class name, line ${i + 1}`} aria-invalid={Boolean(problem)} aria-describedby={problem ? `${at}-problem` : undefined} className={field} maxLength={120} value={l.name} onChange={(e) => set(l.key, { name: e.target.value })} />
                    {problem && (
                      <p id={`${at}-problem`} role="alert" className="mt-1 text-red-700">
                        {problem}
                      </p>
                    )}
                  </td>
                  <td className="p-2 align-top">
                    <select aria-label={`Teacher of ${who}`} className={field} value={l.teacherId} onChange={(e) => set(l.key, { teacherId: e.target.value })}>
                      <option value="">No teacher yet</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="w-32 p-2 align-top">
                    <input aria-label={`Periods of ${who}`} className={field} placeholder="2, 3" maxLength={400} value={l.periods} onChange={(e) => set(l.key, { periods: e.target.value })} />
                  </td>
                  <td className="p-2 align-top">
                    <select aria-label={`When ${who} meets`} className={field} value={l.meets} onChange={(e) => set(l.key, { meets: e.target.value })}>
                      {meetsChoices(quarters, fromMeetsValue(l.meets)).map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pl-1 align-top">
                    <button type="button" className="icon-button" aria-label={`Remove ${who}`} onClick={() => setLines((all) => (all.length > 1 ? all.filter((x) => x.key !== l.key) : [{ ...EMPTY_ROW, key: next.current++ }]))}>
                      <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="m5 5 10 10M15 5 5 15" />
                      </svg>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-slate-700">
        For a class with more than one period, type them all, such as 2, 3. To add a period to a class a teacher already has, use the same name and teacher.
        {noTeacher > 0 && count > 0 && ` ${classCount(noTeacher)} with no teacher ${noTeacher === 1 ? "waits" : "wait"} on the Classes page until you add one.`}
      </p>
      {error && (
        <Message kind="bad" role="alert">
          <p>{error} Nothing was made.</p>
        </Message>
      )}
      <div className="flex flex-wrap justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryButtonClass} onClick={() => setLines((all) => [...all, { ...EMPTY_ROW, key: next.current++ }])}>
            + Add a line
          </button>
          <button type="button" className={secondaryButtonClass} onClick={() => setPasting(true)}>
            Paste from a spreadsheet
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/classes?year=${year}`} className={secondaryButtonClass}>
            Cancel
          </Link>
          <button type="button" className={primaryButtonClass} disabled={!ready || busy || count === 0} onClick={make}>
            {busy ? "Making…" : count === 0 ? "Make classes" : `Make ${classCount(count)}`}
          </button>
        </div>
      </div>
      {pasting && (
        <PastePopUp
          teachers={teachers}
          year={year}
          onClose={() => setPasting(false)}
          onAdd={(p) => {
            add(p.rows);
            setNote(p);
            setPasting(false);
          }}
        />
      )}
    </div>
  );
}

function PastePopUp({ teachers, year, onClose, onAdd }: { teachers: Teacher[]; year: string; onClose: () => void; onAdd: (p: Pasted) => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const read = readPasted(text, teachers);
  return (
    <PopUp
      title="Paste from a spreadsheet"
      onClose={onClose}
      testId="paste-classes"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={read.rows.length === 0} onClick={() => onAdd(read)}>
            {read.rows.length === 0 ? "Add them" : `Add ${classCount(read.rows.length)}`}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          In your spreadsheet, select the columns <b>class name, teacher, periods</b> and <b>meets</b>, copy them, and paste them here. You check the list for {formatSchoolYear(year)} before anything is made.
        </p>
        <label htmlFor={`${id}-t`} className="block font-semibold text-slate-900">
          Your list
        </label>
        <textarea id={`${id}-t`} className={`${field} min-h-48 font-mono`} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Marine Biology\tMr. Osei\t3\tSemester 2\nChemistry\tMs. Rivera\t2, 3\tAll year"} />
        {text.trim() !== "" && <p role="status">{read.rows.length === 0 ? "No classes found yet. Put each class on its own line." : `Found ${classCount(read.rows.length)}.`}</p>}
      </div>
    </PopUp>
  );
}
