"use client";

import { useState } from "react";
import { ChoiceField, NotDefault } from "@/app/ui/assessment-settings";
import { Card } from "@/app/ui/card";
import { savePhotoSharpness } from "@/lib/hand-in-actions";
import { SHARPNESS_HINTS, type Sharpness } from "@/lib/hand-in/settings";

// Class settings › Photos of work (docs/hand-in-grader-calendar-design.md,
// "Sharpness check"): the class's photo check for hand-ins. Each hand-in can
// use its own (its Settings tab). Saves as the teacher edits.

export function PhotoCheckSettings({ courseId, initial }: { courseId: string; initial: Sharpness }) {
  const [value, setValue] = useState<Sharpness>(initial);
  return (
    <Card title="Photos of work (hand-ins)">
      <div className="px-5" data-testid="photo-check-settings">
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
