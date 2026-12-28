"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import { letterFor, type Letters } from "@/lib/letters";
import { savedText, type Closing } from "@/lib/semester-close";
import { askToChange } from "@/lib/semester-close-actions";
import { termName } from "@/lib/semesters";

/** On a closed class's Grades: what's saved is saved, and how to put a mistake right. */
export function ClosedGrades({ courseId, closing, letters }: { courseId: string; closing: Closing | null; letters: Letters | null }) {
  const ready = useInBrowser();
  const [open, setOpen] = useState(false);
  const asked = (closing?.saved ?? []).filter((s) => s.asked);
  if (!closing?.closedAt) {
    return (
      <p className="panel px-4 py-3 text-sm" data-testid="closed-grades">
        <b>Closed grades can’t change by accident.</b> Found a mistake? Ask your admin to reopen the class.
      </p>
    );
  }
  return (
    <section className="panel space-y-3 px-4 py-3 text-sm" data-testid="closed-grades">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-72">
          <b>Closed grades can’t change by accident.</b> Found a mistake? Ask, and your admin approves it.
        </p>
        <button type="button" className={smallSecondaryButtonClass} disabled={!ready} onClick={() => setOpen(true)}>
          Ask to change a grade
        </button>
      </div>
      {asked.length > 0 && (
        <ul className="border-t border-slate-300 pt-2" data-testid="asked-changes">
          {asked.map((s) => (
            <li key={s.studentId}>
              <b>{s.name}:</b> you asked to change {savedText(s.saved)} to {savedText(s.asked!)}. Waiting for an admin.
            </li>
          ))}
        </ul>
      )}
      {open && <Ask courseId={courseId} closing={closing} letters={letters} onClose={() => setOpen(false)} />}
    </section>
  );
}

function Ask({ courseId, closing, letters, onClose }: { courseId: string; closing: Closing; letters: Letters | null; onClose: () => void }) {
  const id = useId();
  const [busy, start] = useTransition();
  const [who, setWho] = useState("");
  const [grade, setGrade] = useState("");
  const [why, setWhy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const student = closing.saved.find((s) => s.studentId === who);
  const n = grade.trim().replace(/%$/, "") === "" ? NaN : Number(grade.trim().replace(/%$/, ""));
  const letter = Number.isFinite(n) ? letterFor(n, letters) : null;
  const send = () => {
    if (!student) return setError("Choose a student.");
    start(async () => {
      const r = await askToChange(courseId, closing.term, student.studentId, n, why);
      if (r.error) setError(r.error);
      else onClose();
    });
  };
  return (
    <PopUp
      title={`Ask to change a ${termName(closing.term)} grade`}
      size="question"
      onClose={onClose}
      testId="ask-to-change"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={busy} onClick={send}>
            {busy ? "Asking…" : "Ask your admin"}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div>
          <label htmlFor={`${id}-who`} className="font-semibold">
            Student
          </label>
          <select id={`${id}-who`} className={inputClass} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Choose a student</option>
            {closing.saved.map((s) => (
              <option key={s.studentId} value={s.studentId}>
                {s.name}
              </option>
            ))}
          </select>
          {student && <p className="mt-1">The grade is {savedText(student.saved)} now.</p>}
        </div>
        <div>
          <label htmlFor={`${id}-grade`} className="font-semibold">
            What should it be?
          </label>
          <div className="mt-1 flex items-center gap-2">
            <input id={`${id}-grade`} inputMode="decimal" className={`${inputClass.replace("mt-1 ", "")} max-w-24`} value={grade} onChange={(e) => setGrade(e.target.value)} />
            <span>% {letter && <b>{letter}</b>}</span>
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-why`} className="font-semibold">
            Why?
          </label>
          <textarea id={`${id}-why`} rows={3} maxLength={500} className={inputClass} value={why} onChange={(e) => setWhy(e.target.value)} aria-describedby={`${id}-says`} />
          <p id={`${id}-says`}>Your admin reads this. The student doesn’t.</p>
        </div>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}
