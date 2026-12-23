"use client";

import { useState } from "react";
import { ChoiceField, NotDefault } from "@/app/ui/assessment-settings";
import { Card } from "@/app/ui/card";
import { FileTypesField } from "@/app/ui/hand-in/file-types-field";
import { saveHandInFileTypes, savePhotoSharpness } from "@/lib/hand-in-actions";
import { FIRST_FILE_TYPES, sameFileTypes, SHARPNESS_HINTS, type FileType, type Sharpness } from "@/lib/hand-in/settings";

// Class settings › Hand-ins: what new hand-ins take (docs/hand-in-file-types-design.md)
// and the class's photo check (docs/hand-in-grader-calendar-design.md, "Sharpness
// check"). Each hand-in can use its own (its Settings tab). Saves as the
// teacher edits.

export function HandInDefaults({ courseId, initial, initialTypes }: { courseId: string; initial: Sharpness; initialTypes: FileType[] }) {
  const [value, setValue] = useState<Sharpness>(initial);
  const [types, setTypes] = useState<FileType[]>(initialTypes);
  return (
    <Card title="Hand-ins">
      <div className="divide-y divide-slate-100 px-5" data-testid="photo-check-settings">
        <FileTypesField
          hint="New hand-ins start with these. Hand-ins you already made keep their own."
          value={types}
          save={(v) => saveHandInFileTypes(courseId, v)}
          onChange={setTypes}
          tag={sameFileTypes(types, FIRST_FILE_TYPES) ? null : <NotDefault />}
          testId="class-file-types"
        />
        <ChoiceField<Sharpness>
          legend="Photo check"
          hint={`${SHARPNESS_HINTS[value]} It runs on the student's device before anything uploads.`}
          value={value}
          choices={[
            ["normal", "Normal"],
            ["relaxed", "Relaxed"],
            ["off", "Off"],
          ]}
          save={(v) => savePhotoSharpness(courseId, v)}
          onChange={setValue}
          disabled={false}
          tag={value !== "normal" ? <NotDefault /> : null}
          testId="class-photo-check"
        />
      </div>
    </Card>
  );
}
