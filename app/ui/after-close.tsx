"use client";

import { useState } from "react";
import { reach } from "@/app/ui/reach";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { ChoiceList } from "@/app/ui/choice-list";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import { SchoolSets } from "@/app/ui/school-sets";
import { showQuestionsAfterClose, showTestQuestionsAfterClose } from "@/lib/after-close-actions";

const NO = "No, only the score and notes";
const YES = "Yes, the way they see them now";
const now = (show: boolean) => (show ? "Yes: the questions, their answers and your feedback" : "No: only the score and notes");

/** Class settings: once the year closes, are questions on tests put away? Saves as it's chosen. */
export function AfterCloseCard({ courseId, show, closed = false, fixed = false }: { courseId: string; show: boolean; closed?: boolean; /** The school decides it for every class. */ fixed?: boolean }) {
  const ready = useInBrowser();
  const [value, setValue] = useState<"no" | "yes">(show ? "yes" : "no");
  const [said, setSaid] = useState<{ error?: string } | null>(null);
  const [busy, start] = useTransition();
  return (
    <Card title="After the school year closes">
      <div className="space-y-3 px-4 py-4 text-sm" data-testid="after-close">
        <ChoiceList
          label="Can students still see the questions on tests and quizzes?"
          value={value}
          disabled={!ready || busy || fixed}
          onChange={(v) => {
            const was = value;
            setValue(v);
            start(async () => {
              const r = await reach(showQuestionsAfterClose(courseId, v === "yes"));
              if (r.error) setValue(was);
              setSaid(r);
            });
          }}
          choices={[
            { value: "no", label: NO, says: "You can use the same questions again next year." },
            { value: "yes", label: closed ? "Yes, the way they saw them before" : YES, says: "They keep the questions, their answers and the feedback you’ve shared." },
          ]}
        />
        {fixed ? <SchoolSets>They always keep their scores and your notes.</SchoolSets> : <p>They always keep their scores and your notes. You can choose differently on any test or quiz.</p>}
        <p role="status" className="min-h-5">
          {busy ? "Saving…" : said?.error ? <span className="text-red-700">{said.error}</span> : said ? "✓ Saved" : ""}
        </p>
      </div>
    </Card>
  );
}

/** One test's own answer, at the top of its Settings. */
export function TestAfterClose({ courseId, testId, title, own, course, fixed = false }: { courseId: string; testId: string; title: string; /** null: the same as the class. */ own: boolean | null; course: boolean; fixed?: boolean }) {
  const ready = useInBrowser();
  const [open, setOpen] = useState(false);
  return (
    <div className="panel mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm" data-testid="test-after-close">
      <p className="min-w-0 flex-1 basis-72">
        <b>After the school year closes, can students still see the questions?</b> <br />
        {now(fixed ? course : (own ?? course))}
        {fixed ? ". Your school sets this for every class" : own === null && ", the same as the class"}.
      </p>
      {!fixed && <button type="button" className={smallSecondaryButtonClass} disabled={!ready} onClick={() => setOpen(true)} aria-label="Change what students see after the year closes">
        Change
      </button>}
      {open && <Choose courseId={courseId} testId={testId} title={title} own={own} course={course} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Choose({ courseId, testId, title, own, course, onClose }: { courseId: string; testId: string; title: string; own: boolean | null; course: boolean; onClose: () => void }) {
  const [value, setValue] = useState<"same" | "no" | "yes">(own === null ? "same" : own ? "yes" : "no");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <PopUp
      title={`${title}: after the year closes`}
      size="question"
      onClose={onClose}
      testId="choose-after-close"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await showTestQuestionsAfterClose(courseId, testId, value === "same" ? null : value === "yes");
                if (r.error) setError(r.error);
                else onClose();
              })
            }
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <ChoiceList
          label="Can students still see its questions?"
          value={value}
          onChange={setValue}
          choices={[
            { value: "same", label: "Same as the class", says: `Right now that’s ${now(course)}.` },
            { value: "no", label: NO },
            { value: "yes", label: YES },
          ]}
        />
        <p>You can change this even after the year is closed.</p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}
