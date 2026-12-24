"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { DateTimeInput } from "@/app/ui/date-time-input";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { RadioRow } from "@/app/ui/radio-row";
import { useToast } from "@/app/ui/toast";
import { withTakeAway } from "@/app/ui/who";
import { duplicateAssessment } from "@/lib/assessment-actions";
import { giveMakeUp } from "@/lib/make-up-actions";
import { otherDatesProblem, nameList, students as count } from "@/lib/who";

// "Make-up for 3 students" on a test's results (docs/some-students-design.md
// §6): the same test again on another day, or a different version in its place.

const COPY = "copy";

export function MakeUp({ courseId, assignmentId, testId, title, students, versions }: { courseId: string; assignmentId: string; testId: string; title: string; students: { id: string; name: string }[]; versions: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={secondaryButtonClass} onClick={() => setOpen(true)}>
        Make-up for {count(students.length)}
      </button>
      {open && <MakeUpPopUp courseId={courseId} assignmentId={assignmentId} testId={testId} title={title} students={students} versions={versions} onClose={() => setOpen(false)} />}
    </>
  );
}

function MakeUpPopUp({
  courseId,
  assignmentId,
  testId,
  title,
  students,
  versions,
  onClose,
}: {
  courseId: string;
  assignmentId: string;
  testId: string;
  title: string;
  students: { id: string; name: string }[];
  versions: { id: string; label: string }[];
  onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [other, setOther] = useState(false);
  const [version, setVersion] = useState(versions[0]?.id ?? COPY);
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [dueAt, setDueAt] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = students.length;
  const them = n === 1 ? students[0].name : `these ${n}`;
  const copying = other && version === COPY;
  const versionTitle = versions.find((v) => v.id === version)?.label.split(" · ")[0] ?? "";
  // Only the dates they've typed are checked as they type.
  const problem = !copying && dueAt ? otherDatesProblem({ opensAt, dueAt, locksAt: null }, { opensAt: null, dueAt: null }, "test", now) : null;
  const typed = (set: (iso: string | null) => void) => (iso: string | null) => {
    setNow(Date.now());
    setError(null);
    set(iso);
  };

  async function go() {
    setBusy(true);
    setError(null);
    try {
      if (copying) {
        // Opens the copy; it comes back only when it couldn't.
        const r = await duplicateAssessment(courseId, testId);
        if (r?.error) setError(r.error);
        return;
      }
      const r = await withTakeAway((take) => giveMakeUp({ courseId, assignmentId, students: students.map((s) => s.id), versionId: other ? version : null, opensAt, dueAt: dueAt! }, take), title);
      if (r.error) return setError(r.error);
      if (!r.saved) return;
      toast({ message: other ? `${versionTitle} is given to ${count(n)}.` : `It opens again for ${count(n)}.` });
      onClose();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <PopUp
      title={`Make-up for ${count(n)}`}
      size="form"
      testId="make-up"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={busy || (!copying && (!dueAt || problem !== null))} aria-busy={busy} onClick={() => void go()} data-testid="make-up-go">
            {busy ? "Saving…" : copying ? "Make a copy" : other ? `Give ${versionTitle} to ${count(n)}` : `Set the new dates for ${count(n)}`}
          </button>
        </>
      }
    >
      <div className="text-sm">
        <p>
          {nameList(students.map((s) => s.name))} missed <span className="font-semibold">{title}</span>.
        </p>
        <div className="mt-4 space-y-3" role="radiogroup" aria-label="How they make it up">
          <RadioRow name={`${id}-how`} checked={!other} onChange={() => setOther(false)} title="The same test, on another day">
            It opens again for {n === 1 ? "this student" : `these ${n}`} only.
          </RadioRow>
          <RadioRow name={`${id}-how`} checked={other} onChange={() => setOther(true)} title="A different version">
            {n === 1 ? `${students[0].name} is` : "They’re"} taken off {title}, so only the version you pick counts for {n === 1 ? "this student" : "them"}.
          </RadioRow>
        </div>
        {other && (
          <div className="mt-3 ml-8">
            <label className="block font-semibold" htmlFor={`${id}-version`}>
              Version
            </label>
            <select id={`${id}-version`} className="box-input mt-1.5 w-full px-2" value={version} onChange={(e) => setVersion(e.target.value)}>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
              <option value={COPY}>Make a copy to change…</option>
            </select>
            {copying && <p className="mt-2 text-slate-600">You get a copy of {title} to change. When it&rsquo;s ready, come back here and pick it for {them}.</p>}
          </div>
        )}
        {!copying && (
          <div className="mt-5 flex flex-wrap gap-4 border-t border-itemline pt-4">
            <div>
              <p className="font-semibold">Opens</p>
              <div className="mt-1.5">
                <DateTimeInput label="Opens" value={opensAt} onChange={typed(setOpensAt)} placeholder="Now" />
              </div>
            </div>
            <div>
              <p className="font-semibold">Due</p>
              <div className="mt-1.5">
                <DateTimeInput label="Due" value={dueAt} onChange={typed(setDueAt)} placeholder="Required" />
              </div>
            </div>
          </div>
        )}
        {(error || problem) && (
          <p role={error ? "alert" : undefined} className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error ?? problem}
          </p>
        )}
      </div>
    </PopUp>
  );
}
