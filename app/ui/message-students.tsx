"use client";

import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useToast } from "@/app/ui/toast";
import { messagePlan } from "@/lib/message-link";

/**
 * "Message N": a new email to these students, in Gmail (a new tab) or the
 * computer's email app, with them in Bcc. Nothing is sent until the teacher
 * presses Send there. Too many to fit in a link: copy the emails instead.
 */
export function MessageStudents({
  students,
  subject,
  teacherEmail,
  testId = "message-students",
}: {
  students: { name: string; email: string | null }[];
  subject: string;
  teacherEmail: string | null;
  testId?: string;
}) {
  const toast = useToast();
  const plan = messagePlan(students, subject, teacherEmail);
  const n = plan.emails.length;
  const who = (k: number) => `${k} ${k === 1 ? "student" : "students"}`;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: `Copied ${what}` });
    } catch {
      toast({ message: "Couldn't copy. Select the text above and copy it instead." });
    }
  };
  return (
    <div className="space-y-2" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-2">
        {plan.gmail && (
          <a href={plan.gmail} target="_blank" rel="noopener noreferrer" className={primaryButtonClass} data-testid={`${testId}-gmail`}>
            Message {who(n)}
            <span className="sr-only"> (opens Gmail in a new tab)</span>
          </a>
        )}
        {n > 0 && (
          <button type="button" className={secondaryButtonClass} onClick={() => void copy(plan.emails.join(", "), `${n} ${n === 1 ? "email" : "emails"}`)} data-testid={`${testId}-copy`}>
            Copy {n} {n === 1 ? "email" : "emails"}
          </button>
        )}
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => void copy(students.map((s) => s.name).join(", "), `${students.length} ${students.length === 1 ? "name" : "names"}`)}
          data-testid={`${testId}-copy-names`}
        >
          Copy {students.length} {students.length === 1 ? "name" : "names"}
        </button>
      </div>
      <p className="text-xs text-slate-600" data-testid={`${testId}-note`}>
        {plan.tooLong
          ? `Too many to fill in for you: copy the ${n} emails and paste them into Bcc.`
          : n > 0
            ? "Opens a new email in Gmail with them in Bcc. Nothing is sent until you press Send."
            : "No emails to use: copy the names instead."}
        {plan.mailto && (
          <>
            {" "}
            <a href={plan.mailto} className="font-medium text-brand-700 underline" data-testid={`${testId}-mailto`}>
              Use my email app instead
            </a>
          </>
        )}
        {plan.missing.length > 0 && ` No email for ${plan.missing.join(", ")}.`}
      </p>
    </div>
  );
}
