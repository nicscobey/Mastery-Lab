"use client";

import { useId, useState } from "react";
import { NotDefault, Row } from "@/app/ui/assessment-settings";
import { inputClass } from "@/app/ui/form-styles";
import type { Hold } from "@/app/ui/open-work";
import { RadioRow } from "@/app/ui/radio-row";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { saveHandIn } from "@/lib/hand-in-actions";
import type { TeacherHandIn } from "@/lib/hand-in-data";
import { SUBMIT_CHOICES, SUBMIT_HINTS, SUBMIT_LABELS, SUBMIT_NOTE_MAX, takesFiles, takesPaper, type SubmitChoice } from "@/lib/submit-by";

// "How do students submit it?" in a hand-in's Settings
// (docs/how-submitted-design.md): the choice changes the student's page, so
// the word in every list can't be wrong. For a paper, where it goes.

export function SubmitByField({
  courseId,
  handIn,
  value,
  onChange,
  hold,
  noteHold,
  handedIn,
  disabled,
}: {
  courseId: string;
  handIn: TeacherHandIn;
  value: SubmitChoice;
  onChange: (v: SubmitChoice) => void;
  /** On work students can open: changes wait for Save changes. */
  hold: Hold<SubmitChoice>;
  noteHold: Hold<string>;
  /** Students who already handed in online. */
  handedIn: number;
  disabled: boolean;
}) {
  const id = useId();
  const save = useAutosave((v: SubmitChoice) => saveHandIn(courseId, handIn.id, { submit_by: v }), { hold });
  const [note, setNote] = useState(noteHold.start);
  const noteSave = useAutosave((v: string) => saveHandIn(courseId, handIn.id, { submit_note: v }), { hold: noteHold });
  return (
    <>
      <Row label="How do students submit it?" hint="Students see this everywhere the work is listed." tag={value !== "online" ? <NotDefault /> : null} saved={<SavedCheck state={save.state} error={save.error} />}>
        <div className="basis-full space-y-3" role="radiogroup" aria-label="How do students submit it?" data-testid="hand-in-submit-by">
          {SUBMIT_CHOICES.map((v) => (
            <RadioRow
              key={v}
              name={`${id}-submit`}
              checked={value === v}
              disabled={disabled}
              onChange={() => {
                onChange(v);
                save.saveNow(v);
              }}
              title={SUBMIT_LABELS[v]}
            >
              {SUBMIT_HINTS[v]}
            </RadioRow>
          ))}
        </div>
        {handedIn > 0 && !takesFiles(value) && (
          <p className="basis-full text-sm text-slate-600" data-testid="submit-by-kept">
            {handedIn === 1 ? "1 student" : `${handedIn} students`} already handed in online. That work stays, and you can still grade it.
          </p>
        )}
      </Row>
      {takesPaper(value) && (
        <Row label="Where should they put it?" htmlFor={`${id}-note`} hint="Optional. Students see it on this hand-in’s page." saved={<SavedCheck state={noteSave.state} error={noteSave.error} />}>
          <input
            id={`${id}-note`}
            type="text"
            maxLength={SUBMIT_NOTE_MAX}
            value={note}
            disabled={disabled}
            placeholder="In the blue tray by the door"
            onChange={(e) => {
              setNote(e.target.value);
              noteSave.schedule(e.target.value);
            }}
            onBlur={() => {
              if (note !== noteHold.start) noteSave.saveNow(note);
            }}
            className={`${inputClass} mt-0 w-full max-w-md`}
            data-testid="hand-in-submit-note"
          />
        </Row>
      )}
    </>
  );
}
