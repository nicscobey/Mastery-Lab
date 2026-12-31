"use client";

import { useEffect, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { scoreText, type ShownAs } from "@/lib/grades";
import { curveScores, fillScores, restoreChanges, scoreRows, type ScorePlace } from "@/lib/score-change-actions";
import { curveAdd, readScore, toCurve, toFill, toPercent, type Curve, type FillWho, type ScoreRow } from "@/lib/score-changes";

const count = (n: number) => `${n} ${n === 1 ? "score" : "scores"}`;

/**
 * "Fill in empty scores…" and "Curve scores…" on an item's menu in Grades
 * (docs/grade-changes-design.md): the choices, then every score it changes,
 * now and after. Nothing is saved until Apply, and the message after has Undo.
 */
export function ChangeScores({
  kind,
  place,
  title,
  period,
  show,
  onClose,
}: {
  kind: "fill" | "curve";
  place: ScorePlace;
  title: string;
  period: string | null;
  /** Points or percent, as the column shows them. */
  show: ShownAs;
  onClose: () => void;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<ScoreRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [who, setWho] = useState<FillWho>("missing");
  const [by, setBy] = useState<Curve["by"]>("add");
  const [text, setText] = useState(kind === "fill" ? "0" : "5");
  const [unit, setUnit] = useState<"percent" | "points">(show.as === "points" && show.worth > 0 ? "points" : "percent");
  const [over, setOver] = useState(false);
  const { courseId, activityId, periodId, semester } = place;
  useEffect(() => {
    let live = true;
    scoreRows({ courseId, activityId, periodId, semester }).then(
      (r) => live && ("error" in r ? setError(r.error) : setRows(r.rows)),
      () => live && setError("Couldn't load the scores. Check your connection, then close this and try again."),
    );
    return () => {
      live = false;
    };
  }, [courseId, activityId, periodId, semester]);

  const typed = readScore(text, unit === "points" ? show.worth : 100);
  const percent = typed === null ? null : toPercent(typed, unit, show.worth);
  const typing = kind === "fill" || by === "add";
  const curve: Curve = by === "top" ? { by } : { by, add: percent };
  const next = !rows ? [] : kind === "fill" ? toFill(rows, who, percent) : toCurve(rows, curve, over);
  const add = rows && kind === "curve" ? curveAdd(rows, curve) : null;
  const shownAs: ShownAs = { as: unit, worth: show.worth };

  const apply = () =>
    start(async () => {
      setError(null);
      const r = await (kind === "fill" ? fillScores(place, who, percent!, next) : curveScores(place, curve, over, next)).catch(() => ({
        error: "Couldn't save. Check your connection and try again.",
      }));
      if ("error" in r) return setError(r.error);
      toast({
        message: kind === "fill" ? `Filled in ${count(r.count)} on ${title}.` : `Curved ${count(r.count)} on ${title}.`,
        undo: () => restoreChanges(place, kind, r.before),
      });
      onClose();
    });

  return (
    <PopUp
      title={kind === "fill" ? "Fill in empty scores" : "Curve scores"}
      onClose={onClose}
      size="question"
      testId="change-scores"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={apply} disabled={pending || next.length === 0} className={primaryButtonClass}>
            {pending ? "Saving…" : next.length === 0 ? "Apply" : `Apply to ${count(next.length)}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-slate-900">{title}</span> · {period ?? "All periods"}
        </p>
        {!rows ? (
          !error && <p role="status">Loading the scores…</p>
        ) : (
          <>
            {kind === "fill" ? (
              <fieldset>
                <legend className="font-semibold">Who gets it</legend>
                <Pick name="fill-who" label="Students who are missing it" on={who === "missing"} pick={() => setWho("missing")} />
                <Pick name="fill-who" label="Everyone with no score, due or not" on={who === "all"} pick={() => setWho("all")} />
              </fieldset>
            ) : (
              <fieldset>
                <legend className="font-semibold">How to curve</legend>
                <Pick name="curve-by" label="Add the same to every score" on={by === "add"} pick={() => setBy("add")} />
                <Pick name="curve-by" label="Make the highest score 100%, and add as much to the rest" on={by === "top"} pick={() => setBy("top")} />
              </fieldset>
            )}
            {typing && (
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2">
                  {kind === "fill" ? "Score" : "Add"}
                  <input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={percent === null} className={`${inputClass} mt-0 w-20`} />
                </label>
                {show.worth > 0 ? (
                  <select aria-label="Points or percent" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} className={`${inputClass} mt-0 w-auto`}>
                    <option value="percent">percent</option>
                    <option value="points">points (out of {Number(show.worth.toFixed(2))})</option>
                  </select>
                ) : (
                  "percent"
                )}
              </div>
            )}
            {kind === "curve" && (
              <label className="flex min-h-10 items-center gap-2.5">
                <input type="checkbox" checked={over} onChange={(e) => setOver(e.target.checked)} />
                Allow more than 100%
              </label>
            )}
            <p className="text-sm text-slate-600">
              {kind === "fill"
                ? "If a student hands it in later, their real score replaces this one once it’s graded. Work that’s waiting to be graded, or that a student has open, is left alone. So are scores you typed."
                : "Missing, excused and filled-in work isn’t curved. Curving again starts from the real scores."}
            </p>
            <div aria-live="polite">
              {typing && percent === null ? (
                <p className="text-red-700">Type a number from 0 to {unit === "points" ? Number(show.worth.toFixed(2)) : 100}.</p>
              ) : next.length === 0 ? (
                <p>{kind === "fill" ? "No empty scores to fill in." : by === "top" && rows.some((r) => r.score !== null) ? "The highest score is already 100%." : "No scores to curve."}</p>
              ) : (
                <p className="font-semibold">
                  Changes {count(next.length)}
                  {add !== null && `, adding ${scoreText(add, shownAs)}`}
                </p>
              )}
            </div>
            {next.length > 0 && (
              <div className="max-h-64 overflow-y-auto rounded-lg border border-itemline" tabIndex={0} role="group" aria-label="Scores before and after">
                <table className="site-table w-full text-sm" data-testid="score-preview">
                  <thead>
                    <tr>
                      <th scope="col" className="px-3 py-2">Student</th>
                      <th scope="col" className="px-3 py-2">Now</th>
                      <th scope="col" className="px-3 py-2">After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {next.map((s) => (
                      <tr key={s.id}>
                        <th scope="row" className="px-3 py-2 text-left font-medium">{s.name}</th>
                        <td className="px-3 py-2">{s.from === null ? "None" : scoreText(s.from, shownAs)}</td>
                        <td className="px-3 py-2 font-semibold">{scoreText(s.to, shownAs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}

function Pick({ name, label, on, pick }: { name: string; label: string; on: boolean; pick: () => void }) {
  return (
    <label className="flex min-h-10 items-center gap-2.5">
      <input type="radio" name={name} checked={on} onChange={pick} />
      {label}
    </label>
  );
}
