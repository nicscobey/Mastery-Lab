"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { CloseIcon, PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { copyRubric, shareRubric } from "@/lib/rubric-actions";
import type { LibraryRubric, SharedWith, Teacher } from "@/lib/rubric-data";

/** "Share or copy": a copy for the teacher's other classes, and who else can see it. */
export function ShareRubric({ rubric, classes, teachers, onClose, onDone }: { rubric: LibraryRubric; classes: { id: string; name: string }[]; teachers: Teacher[]; onClose: () => void; onDone: () => void }) {
  const others = classes.filter((c) => c.id !== rubric.courseId);
  const [to, setTo] = useState<string[]>([]);
  const [shared, setShared] = useState<SharedWith>(rubric.shared);
  const [chosen, setChosen] = useState<string[]>(rubric.teachers);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const id = useId();
  // The email is there when two teachers have the same name.
  const words = (t: Teacher) => (t.email ? `${t.name} (${t.email})` : t.name);
  const nameOf = (id: string) => {
    const t = teachers.find((x) => x.id === id);
    return t ? words(t) : "A teacher";
  };
  const sameTeachers = chosen.length === rubric.teachers.length && chosen.every((t) => rubric.teachers.includes(t));
  const sharing = shared !== rubric.shared || (shared === "some" && !sameTeachers);
  const missing = shared === "some" && chosen.length === 0;
  const copies = to.length === 1 ? "Copy to 1 class" : `Copy to ${to.length} classes`;
  const label = to.length && sharing ? `${copies} and save sharing` : to.length ? copies : sharing ? (shared === "none" ? "Stop sharing" : "Share") : "Save";

  const go = () =>
    start(async () => {
      setError(null);
      if (sharing) {
        const r = await shareRubric(rubric.courseId, rubric.id, shared, chosen);
        if (r.error) return setError(r.error);
      }
      if (to.length) {
        const r = await copyRubric(rubric.courseId, rubric.id, to);
        if (r.error) return setError(r.error);
      }
      toast({ message: to.length ? `Copied to ${to.length === 1 ? (others.find((c) => c.id === to[0])?.name ?? "1 class") : `${to.length} classes`}.` : shared === "none" ? "Only you can see it now." : "Shared." });
      onDone();
    });

  const who = (value: SharedWith, title: string, hint: string) => (
    <label className="flex items-start gap-3 text-sm">
      <input type="radio" name={`${id}-who`} className="mt-0.5" checked={shared === value} onChange={() => setShared(value)} />
      <span>
        <span className="block font-medium text-slate-900">{title}</span>
        {hint && <span className="block text-slate-600">{hint}</span>}
      </span>
    </label>
  );

  return (
    <PopUp
      title={`Share or copy “${rubric.rubric.name}”`}
      onClose={onClose}
      testId="share-rubric"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={pending || missing || (!sharing && to.length === 0)} onClick={go}>
            {pending ? "Saving…" : label}
          </button>
        </>
      }
    >
      <div className="text-sm">
        <h3 className="text-base font-bold text-navy">Copy it to your classes</h3>
        {others.length === 0 ? (
          <p className="mt-2 text-slate-700">You have no other open classes.</p>
        ) : (
          <>
            <div className="mt-2 grid gap-2.5 sm:grid-cols-3">
              {others.map((c) => (
                <label key={c.id} className="flex items-start gap-3">
                  <input type="checkbox" className="mt-0.5" checked={to.includes(c.id)} onChange={(e) => setTo(e.target.checked ? [...to, c.id] : to.filter((x) => x !== c.id))} />
                  <span className="min-w-0 font-medium text-slate-900">{c.name}</span>
                </label>
              ))}
            </div>
            <p className="mt-3 text-slate-700">Each class gets its own copy. Changing one never changes another.</p>
          </>
        )}
        <fieldset className="mt-5 border-t border-itemline pt-4">
          <legend className="sr-only">Share it with other teachers</legend>
          <h3 className="text-base font-bold text-navy">Share it with other teachers</h3>
          <div className="mt-2 space-y-2.5">
            {who("none", "Only me", "No other teacher can see it.")}
            {who("school", "Every teacher at my school", "They find it under “From other teachers” when they pick a rubric.")}
            {who("some", "Teachers I choose", "")}
          </div>
          {shared === "some" && (
            <div className="mt-2 ml-7 flex flex-wrap items-center gap-2">
              {chosen.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-md border border-box bg-white py-0.5 pr-0.5 pl-2.5 font-medium">
                  {nameOf(t)}
                  <button type="button" className="icon-button" aria-label={`Remove ${nameOf(t)}`} onClick={() => setChosen(chosen.filter((x) => x !== t))}>
                    <CloseIcon className="size-4" />
                  </button>
                </span>
              ))}
              {teachers.length > chosen.length ? (
                <select aria-label="Add a teacher" value="" onChange={(e) => setChosen([...chosen, e.target.value])} className="box-input w-56 px-2">
                  <option value="" disabled>
                    Add a teacher
                  </option>
                  {teachers.filter((t) => !chosen.includes(t.id)).map((t) => (
                    <option key={t.id} value={t.id}>
                      {words(t)}
                    </option>
                  ))}
                </select>
              ) : (
                teachers.length === 0 && <p className="text-slate-600">There are no other teachers yet.</p>
              )}
            </div>
          )}
          <p className="mt-3 text-slate-700">They can look at it and take a copy for their class. They can’t change yours, and they never see your students’ scores.</p>
        </fieldset>
        {error && (
          <Message kind="bad" role="alert" className="mt-3">
            {error}
          </Message>
        )}
      </div>
    </PopUp>
  );
}
