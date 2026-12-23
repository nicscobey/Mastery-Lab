"use client";

import { useEffect, useState } from "react";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { MessageStudents } from "@/app/ui/message-students";
import { PopUp } from "@/app/ui/pop-up";
import { ToastProvider } from "@/app/ui/toast";
import { readPercent, studentsWho, type ItemStudent, type Who } from "@/lib/message-who";
import { itemStudents } from "@/lib/message-who-actions";
import type { Term } from "@/lib/semesters";

const CHOICES: { id: Who; label: string }[] = [
  { id: "missing", label: "Are missing it" },
  { id: "not_started", label: "Haven’t started" },
  { id: "below", label: "Scored below" },
  { id: "above", label: "Scored above" },
];

/** Picks who to write to about one item, then opens an email to them. STEMwise sends nothing itself. */
export function MessageWho({
  courseId,
  activityId,
  title,
  period,
  semester,
  onClose,
}: {
  courseId: string;
  activityId: string;
  title: string;
  /** The one period shown, or null for all of them. */
  period: { id: string; label: string } | null;
  semester: Term | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<{ students: ItemStudent[]; teacherEmail: string | null } | { error: string } | null>(null);
  const [who, setWho] = useState<Who>("missing");
  const [text, setText] = useState("70");
  const periodId = period?.id ?? null;
  useEffect(() => {
    let live = true;
    itemStudents(courseId, activityId, periodId, semester).then(
      (r) => live && setData(r),
      () => live && setData({ error: "Couldn't load the students. Check your connection, then close this and try again." }),
    );
    return () => {
      live = false;
    };
  }, [courseId, activityId, periodId, semester]);

  const percent = readPercent(text);
  const byScore = who === "below" || who === "above";
  const chosen = data && "students" in data ? studentsWho(data.students, who, percent) : [];
  return (
    <PopUp
      title="Message students who…"
      onClose={onClose}
      size="question"
      testId="message-who"
      strip={
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          Close
        </button>
      }
    >
      <ToastProvider>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{title}</span> · {period ? period.label : "All periods"}
          </p>
          {!data ? (
            <p role="status">Loading the students…</p>
          ) : "error" in data ? (
            <p role="alert" className="text-red-700">
              {data.error}
            </p>
          ) : (
            <>
              <fieldset>
                <legend className="sr-only">Students who</legend>
                {CHOICES.map((c) => (
                  <label key={c.id} className="flex min-h-10 items-center gap-2.5">
                    <input type="radio" name="message-who" checked={who === c.id} onChange={() => setWho(c.id)} />
                    <span className="flex-1">{c.label}{(c.id === "below" || c.id === "above") && "…"}</span>
                    {c.id !== "below" && c.id !== "above" && <span className="text-sm text-slate-600">{studentsWho(data.students, c.id, null).length}</span>}
                  </label>
                ))}
              </fieldset>
              {byScore && (
                <label className="flex items-center gap-2">
                  {who === "below" ? "Below" : "Above"}
                  <input
                    inputMode="decimal"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    aria-invalid={percent === null}
                    className={`${inputClass} mt-0 w-20`}
                  />
                  %
                </label>
              )}
              <div aria-live="polite" className="space-y-3">
                {byScore && percent === null ? (
                  <p className="text-red-700">Type a percent, such as 70.</p>
                ) : chosen.length === 0 ? (
                  <p>No students to message.</p>
                ) : (
                  <>
                    <p data-testid="message-who-names">
                      <span className="font-semibold">
                        {chosen.length} {chosen.length === 1 ? "student" : "students"}:
                      </span>{" "}
                      {chosen.map((s) => s.name).join(", ")}
                    </p>
                    <MessageStudents students={chosen} subject={title} teacherEmail={data.teacherEmail} testId="message-who-send" />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </ToastProvider>
    </PopUp>
  );
}
