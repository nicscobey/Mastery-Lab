"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { NotDefault, Row } from "@/app/ui/assessment-settings";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import type { FieldSpec, Hold } from "@/app/ui/open-work";
import { PopUp } from "@/app/ui/pop-up";
import { ChangeRubric, PickRubric, RubricCard } from "@/app/ui/rubric/pick";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { saveHandIn } from "@/lib/hand-in-actions";
import { plainNumber, pointsWord, rubricLine, rubricTotal, sameScoring, type Rubric, type RubricUse } from "@/lib/rubric";

// A hand-in's rubric, in its settings (docs/rubrics-design.md): which one,
// whether it sets the score, and what students do with it.

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const usedInText = (u: RubricUse | null) =>
  u ? [`${u.rubric.name}, ${rubricLine(u.rubric)}`, u.sets_score ? "sets the score" : "for feedback only", u.show_before ? "shown before handing in" : "shown with the score", ...(u.self_score ? ["students score themselves"] : [])].join("; ") : "No rubric";

/** Its part in Save changes. */
export const rubricSpec = (saved: RubricUse | null): FieldSpec<RubricUse | null> => ({
  key: "settings.rubric_use",
  op: "settings",
  saved,
  send: (v) => ({ rubric_use: v }),
  read: (sent) => (sent as { rubric_use: RubricUse | null }).rubric_use,
  lines: (was, now) => (usedInText(was) === usedInText(now) ? [{ label: "Rubric", now: "Its rows or descriptions changed" }] : [{ label: "Rubric", was: usedInText(was), now: usedInText(now) }]),
});

export function RubricOnHandIn({
  courseId,
  handInId,
  points,
  use,
  hold,
  graded,
  handedIn,
  disabled,
  onChange,
}: {
  courseId: string;
  handInId: string;
  /** What the hand-in is worth now. */
  points: number;
  use: RubricUse | null;
  hold: Hold<RubricUse | null>;
  /** Students with a score already, and with anything handed in. */
  graded: number;
  handedIn: number;
  disabled: boolean;
  /** `points`: what the hand-in is worth now, when the rubric sets it. */
  onChange: (use: RubricUse | null, points?: number) => void;
}) {
  const [open, setOpen] = useState<"pick" | "change" | null>(null);
  const [asking, setAsking] = useState<RubricUse | null>(null);
  const save = useAutosave((v: RubricUse | null) => saveHandIn(courseId, handInId, { rubric_use: v }), { hold });

  const put = (next: RubricUse | null) => {
    onChange(next, next?.sets_score ? rubricTotal(next.rubric) : undefined);
    save.saveNow(next);
  };
  /** Work already scored: the teacher says what happens to it first. */
  const change = (next: RubricUse) => {
    setOpen(null);
    const clean = { ...next };
    delete clean.regrade;
    if (graded === 0 || sameScoring(hold.base, clean)) return put(clean);
    if (use && sameScoring(use, clean)) return put({ ...clean, regrade: use.regrade });
    setAsking(clean);
  };
  const put1 = (part: Partial<RubricUse>) => use && change({ ...use, ...part });
  const withRubric = (rubric: Rubric, id: string | null): RubricUse => ({
    ...(use ?? { sets_score: true, show_before: true, show_total: true, self_score: false }),
    rubric,
    rubric_id: id,
    sets_score: rubric.scoring === "points" && rubricTotal(rubric) > 0 && (use?.rubric.scoring === "points" ? use.sets_score : true),
  });
  const remove = async () => {
    const yes = await askConfirm({ message: graded ? `Remove the rubric? The ${graded === 1 ? "student" : `${graded} students`} already scored keep their scores and see how each row went. You type one score for the rest.` : "Remove the rubric? You’ll type one score instead.", action: "Remove rubric" });
    if (yes) put(null);
  };
  const saved = <SavedCheck state={save.state} error={save.error} />;
  const canSet = !!use && use.rubric.scoring === "points" && rubricTotal(use.rubric) > 0;

  return (
    <>
      <Row label="Rubric (optional)" tag={use ? <NotDefault /> : null} saved={saved}>
        <div className="w-full space-y-4" data-testid="hand-in-rubric">
          {use ? (
            <>
              <RubricCard rubric={use.rubric} disabled={disabled} onChange={() => setOpen("change")} onAnother={() => setOpen("pick")} onRemove={() => void remove()} />
              {canSet ? (
                <fieldset className="space-y-3" disabled={disabled}>
                  <legend className="sr-only">What the rubric does</legend>
                  <Choice type="radio" name="rubric-sets" on={use.sets_score} set={() => put1({ sets_score: true })} label="It sets the score" hint="The rows add up to the student’s score." />
                  <Choice type="radio" name="rubric-sets" on={!use.sets_score} set={() => put1({ sets_score: false })} label="It’s for feedback only" hint="Students see how each row went. You type the score." />
                </fieldset>
              ) : (
                <p className="text-sm text-slate-700">It’s for feedback only: students see how each row went, and you type the score.</p>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={secondaryButtonClass} disabled={disabled} onClick={() => setOpen("pick")} data-testid="add-rubric">
                Add a rubric
              </button>
              <p className="text-sm text-slate-600">Score it row by row, with a click for each.</p>
            </div>
          )}
        </div>
      </Row>
      {use && (
        <Row label="What students do with the rubric">
          <fieldset className="space-y-3" disabled={disabled}>
            <legend className="sr-only">What students do with the rubric</legend>
            <Choice on={use.show_before} set={(v) => put1({ show_before: v })} label="See the rubric before they hand in" />
            {!use.sets_score && canSet && <Choice on={use.show_total} set={(v) => put1({ show_total: v })} label="See the rubric’s total" hint="Turn this off if it doesn’t match the score you type." />}
            <Choice on={use.self_score} set={(v) => put1({ self_score: v })} label="Score themselves after they hand in" hint="You see it when you grade. It doesn’t change their grade." />
          </fieldset>
        </Row>
      )}
      {open === "pick" && (
        <PickRubric
          courseId={courseId}
          current={use?.rubric_id ?? null}
          changeNote={(r) => {
            const next = withRubric(r, null);
            const total = rubricTotal(r);
            return next.sets_score && total !== points ? `Points will change from ${plainNumber(points)} to ${plainNumber(total)}, to match this rubric.` : null;
          }}
          onClose={() => setOpen(null)}
          onPick={(p) => change(withRubric(p.rubric, p.id))}
        />
      )}
      {open === "change" && use && (
        <ChangeRubric
          rubric={use.rubric}
          what="hand-in"
          onClose={() => setOpen(null)}
          onSave={(r) => (same(r, use.rubric) ? setOpen(null) : change({ ...withRubric(r, use.rubric_id) }))}
        />
      )}
      {asking && (
        <AlreadyScored
          was={hold.base}
          now={asking}
          oldPoints={points}
          graded={graded}
          handedIn={handedIn}
          onClose={() => setAsking(null)}
          onGo={(regrade) => {
            put({ ...asking, regrade });
            setAsking(null);
          }}
        />
      )}
    </>
  );
}

function Choice({ on, set, label, hint, type = "checkbox", name }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; type?: "radio" | "checkbox"; name?: string }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type={type} name={name} checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 size-4 shrink-0" />
      <span>
        <span className="block font-medium text-slate-900">{label}</span>
        {hint && <span className="block text-slate-600">{hint}</span>}
      </span>
    </label>
  );
}

/** "You changed Calculations from 6 points to 8." when that's all it was. */
function whatChanged(was: RubricUse | null, now: RubricUse): React.ReactNode {
  if (!was) return "You added a rubric.";
  if (was.sets_score !== now.sets_score) return now.sets_score ? "The rubric now sets the score." : "The rubric is now for feedback only.";
  const a = was.rubric.rows;
  const b = now.rubric.rows;
  const moved = a.length === b.length ? b.flatMap((r, i) => (r.title === a[i].title && r.points !== a[i].points ? [i] : [])) : [];
  if (moved.length === 1 && b.every((r, i) => i === moved[0] || (r.title === a[i].title && r.points === a[i].points))) {
    const i = moved[0];
    return (
      <>
        You changed <span className="font-semibold">{b[i].title}</span> from {pointsWord(a[i].points)} to {plainNumber(b[i].points)}.
      </>
    );
  }
  return "You changed how it’s scored.";
}

/** Changing a rubric once some work is scored: keep those scores, or grade them again. */
function AlreadyScored({ was, now, oldPoints, graded, handedIn, onClose, onGo }: { was: RubricUse | null; now: RubricUse; oldPoints: number; graded: number; handedIn: number; onClose: () => void; onGo: (regrade: "keep" | "redo") => void }) {
  const [redo, setRedo] = useState(false);
  const those = graded === 1 ? "that score" : `those ${graded} scores`;
  const rest = handedIn - graded;
  const to = now.sets_score ? rubricTotal(now.rubric) : oldPoints;
  return createPortal(
    <PopUp
      title={graded === 1 ? "1 student already has a score" : `${graded} students already have scores`}
      testId="already-scored"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Go back
          </button>
          <button type="button" className={primaryButtonClass} onClick={() => onGo(redo ? "redo" : "keep")}>
            {redo ? `Grade ${graded === 1 ? "that one" : `those ${graded}`} again` : `Keep ${those}`}
          </button>
        </>
      }
    >
      <div className="text-sm">
        <p>
          {whatChanged(was, now)} {handedIn === 1 ? "1 student" : `${handedIn} students`} handed in this work, and {graded} {graded === 1 ? "is" : "are"} graded.
        </p>
        <div className="mt-4 space-y-3">
          <Choice
            type="radio"
            name="already"
            on={!redo}
            set={() => setRedo(false)}
            label={`Keep ${those}`}
            hint={`${graded === 1 ? "It stays as it is" : "They stay as they are"}, out of ${plainNumber(oldPoints)}.${rest > 0 ? ` The other ${rest} ${rest === 1 ? "is" : "are"} graded with the new rubric, out of ${plainNumber(to)}.` : ` Work handed in from now on is graded with the new rubric, out of ${plainNumber(to)}.`}`}
          />
          <Choice type="radio" name="already" on={redo} set={() => setRedo(true)} label={graded === 1 ? "Grade that one again" : `Grade those ${graded} again`} hint={`${graded === 1 ? "The student keeps" : "Each keeps"} their score until you’ve graded them with the new rubric. Rows you didn’t change stay filled in.`} />
        </div>
      </div>
    </PopUp>,
    document.body,
  );
}
