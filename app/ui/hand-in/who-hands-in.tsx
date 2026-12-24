"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Row } from "@/app/ui/assessment-settings";
import type { Hold } from "@/app/ui/open-work";
import { RadioRow } from "@/app/ui/radio-row";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { saveHandIn } from "@/lib/hand-in-actions";
import type { TeacherHandIn } from "@/lib/hand-in-data";
import { classGroupsPath } from "@/lib/paths";

// "Who hands it in" in a hand-in's Settings (docs/some-students-design.md §5):
// each student, or one for each of the class's lab tables or project teams.

export function WhoHandsIn({ courseId, handIn, hold, handedIn, disabled }: { courseId: string; handIn: TeacherHandIn; hold: Hold<string | null>; handedIn: number; disabled: boolean }) {
  const id = useId();
  const sets = handIn.groupSets;
  const [setId, setSetId] = useState(hold.start);
  const save = useAutosave((v: string | null) => saveHandIn(courseId, handIn.id, { group_set_id: v }), { hold });
  const pick = (v: string | null) => {
    setSetId(v);
    save.saveNow(v);
  };
  return (
    <>
      <Row label="Who hands it in" saved={<SavedCheck state={save.state} error={save.error} />}>
        <div className="basis-full space-y-3" role="radiogroup" aria-label="Who hands it in" data-testid="who-hands-in">
          <RadioRow name={`${id}-who`} checked={setId === null} disabled={disabled} onChange={() => pick(null)} title="Each student">
            Everyone hands in their own.
          </RadioRow>
          <RadioRow name={`${id}-who`} checked={setId !== null} disabled={disabled || sets.length === 0} onChange={() => pick(sets[0].id)} title="One for each group">
            Anyone in the group can hand it in, and it counts for all of them.
          </RadioRow>
          {sets.length === 0 && (
            <p className="ml-7 text-sm text-slate-600">
              This class has no groups yet.{" "}
              <Link href={classGroupsPath(courseId, {})} className="font-semibold text-brand-700 underline underline-offset-2">
                Make lab tables or teams
              </Link>
            </p>
          )}
        </div>
        {handedIn > 0 && <p className="basis-full text-sm text-slate-600">Work that’s handed in already stays as it is. A change here is for what comes in next.</p>}
      </Row>
      {setId !== null && (
        <>
          <Row label="Groups" htmlFor={`${id}-set`}>
            <select id={`${id}-set`} className="box-input max-w-full px-2" value={setId} disabled={disabled} onChange={(e) => pick(e.target.value)} data-testid="hand-in-group-set">
              {sets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <p className="basis-full text-sm text-slate-600">Groups can still change until someone hands in. After that, this work keeps the group it had.</p>
          </Row>
          <Row label="Score">
            <p className="text-sm text-slate-900">Everyone in the group gets the group’s score. You can change it for one student when you grade.</p>
          </Row>
          <Row label="Not in a group">
            <p className="text-sm text-slate-900">They hand in on their own.</p>
          </Row>
        </>
      )}
    </>
  );
}
