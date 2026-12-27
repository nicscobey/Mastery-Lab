"use client";

import Link from "next/link";
import { useCallback, useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { askConfirm } from "@/app/ui/confirm";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useLeaving } from "@/app/ui/save-changes";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { savePassage } from "@/lib/passage-actions";
import { skillPath } from "@/lib/paths";

/**
 * A shared passage (K5): a reading, data table or scenario that several
 * questions use. Its text is at the Question level (docs/resources-design.md
 * §1a). A passage students have been given keeps its text for them: saving a
 * change makes a new version for the questions nobody has been given yet.
 */
export function PassageEditor(props: PassageProps) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <PassageFields key={generation} {...props} onSubmit={markSubmitted} onLeave={markSubmitted} />;
}

type PassageProps = {
  courseId: string;
  objectiveId: string;
  passage: { id: string; title: string; html: string; frozen: boolean } | null;
};

function PassageFields({ courseId, objectiveId, passage, onSubmit, onLeave }: PassageProps & { onSubmit: () => void; onLeave: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(savePassage, undefined);
  const [html, setHtml] = useState(passage?.html ?? "");
  // Kept in state: a refused save resets the form, and the title must stay.
  const [title, setTitle] = useState(passage?.title ?? "");
  const [written, setWritten] = useState(false);
  const isNew = passage === null;
  const ask = useCallback(async () => {
    const go = await askConfirm({
      message: isNew ? "Leave without saving this passage? What you wrote is lost." : "Leave without saving? What you changed in this passage is lost.",
      action: "Leave",
      stay: "Keep writing",
    });
    // Lost, as it said: coming back to this page starts over.
    if (go) onLeave();
    return go;
  }, [isNew, onLeave]);
  useLeaving(written && !pending, ask);

  return (
    <form action={action} onSubmit={onSubmit} onInput={() => setWritten(true)} className="space-y-5" data-testid="passage-form">
      <input type="hidden" name="course" value={courseId} />
      <input type="hidden" name="objectiveId" value={objectiveId} />
      <input type="hidden" name="passageId" value={passage?.id ?? ""} />
      <input type="hidden" name="body" value={html} />

      <div>
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
          Title
        </label>
        <input
          id={`${id}-title`}
          name="title"
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Lab data: reaction rates"
          className={inputClass}
          aria-describedby={`${id}-title-help`}
        />
        <p id={`${id}-title-help`} className="mt-1 text-xs text-slate-500">
          Only you see the title. Students see the passage itself.
        </p>
      </div>

      <div>
        <FullEditor
          level="question"
          label="Passage"
          value={passage?.html ?? ""}
          onChange={setHtml}
          placeholder="The reading, data table or scenario the questions are about"
          testId="passage-editor"
        />
        {passage?.frozen && (
          <p className="mt-1 text-sm text-amber-800" data-testid="passage-frozen-note">
            Students have answered questions about this passage. If you change its text, those answers keep the passage as it was,
            and the questions nobody has answered yet get the new text.
          </p>
        )}
      </div>

      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save passage"}
        </button>
        <button type="submit" name="next" value="question" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          Save and add a question
        </button>
        <Link href={skillPath(courseId, objectiveId)} className="btn btn-plain">
          Cancel
        </Link>
      </div>
    </form>
  );
}
