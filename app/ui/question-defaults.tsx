"use client";

import { useState } from "react";
import { NotDefault, SwitchField } from "@/app/ui/assessment-settings";
import { Card } from "@/app/ui/card";
import { saveAnswerFeedback } from "@/lib/question-default-actions";

// Class settings › Questions: how new questions start in this class.

export function QuestionDefaults({ courseId, initial }: { courseId: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  return (
    <Card title="Questions">
      <div className="divide-y divide-slate-100 px-5" data-testid="question-defaults">
        <SwitchField
          label="Feedback for each answer"
          hint="New questions start with this on or off. You can switch it on any question, and questions you already wrote keep their own."
          value={on}
          save={(v) => saveAnswerFeedback(courseId, v)}
          onChange={setOn}
          disabled={false}
          tag={on ? <NotDefault /> : null}
          testId="class-answer-feedback"
        />
      </div>
    </Card>
  );
}
