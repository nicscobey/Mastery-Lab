"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { useCarefulSave } from "@/app/ui/careful-save";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { PopUp } from "@/app/ui/pop-up";
import { RubricEditor } from "@/app/ui/rubric/editor";
import { NewRubricFields, newRubricProblem, useNewRubric } from "@/app/ui/rubric/new-rubric";
import { ShareRubric } from "@/app/ui/rubric/share";
import { RubricToRead } from "@/app/ui/rubric/view";
import { SaveStatusPill, SaveStatusProvider, useAutosave } from "@/app/ui/save-status";
import { ToastProvider, useToast } from "@/app/ui/toast";
import { rubricPath, rubricsPath } from "@/lib/paths";
import { createRubric, updateRubricUses } from "@/lib/rubric-actions";
import type { LibraryRubric, Teacher } from "@/lib/rubric-data";
import { fromDraft, rubricLine, toDraft, type Rubric, type RubricDraft, type RubricStart } from "@/lib/rubric";

/** A rubric's own page: saves as the teacher edits. Work that uses it has its own copy. */
export function RubricPage(props: { courseId: string; rubric: LibraryRubric; classes: { id: string; name: string }[]; teachers: Teacher[] }) {
  return (
    <ToastProvider>
      <SaveStatusProvider>
        <Editor {...props} />
      </SaveStatusProvider>
    </ToastProvider>
  );
}

/** As a save stores it. */
const checked = (r: Rubric): Rubric => fromDraft(toDraft(r)).rubric ?? r;

function Editor({ courseId, rubric: item, classes, teachers }: { courseId: string; rubric: LibraryRubric; classes: { id: string; name: string }[]; teachers: Teacher[] }) {
  const [draft, setDraft] = useState<RubricDraft>(() => toDraft(item.rubric));
  const [open, setOpen] = useState<"share" | "see" | null>(null);
  const [changed, setChanged] = useState(false);
  const [updating, startUpdate] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const [first] = useState(() => checked(item.rubric));
  const send = useCarefulSave("rubric", courseId, item.id, first);
  const save = useAutosave(async (d: RubricDraft) => {
    const made = fromDraft(d);
    if (made.problem !== undefined) return { error: made.problem, retry: false };
    const r = await send(made.rubric);
    if (!r?.error) setChanged(true);
    return r;
  });
  const now = fromDraft(draft);
  const change = (next: RubricDraft) => {
    setDraft(next);
    save.schedule(next);
  };
  const live = item.uses.filter((u) => !u.fixed);
  const hands = live.filter((u) => u.kind === "handin").length;
  const questions = live.length - hands;
  const where = [hands && `${hands} ${hands === 1 ? "hand-in" : "hand-ins"}`, questions && `${questions} ${questions === 1 ? "question" : "questions"}`].filter(Boolean).join(" and ");
  const saving = save.state === "saving" || save.state === "error" || save.state === "failed";

  return (
    <>
      <PageTop>
        <Link href={rubricsPath(courseId)} className={backLinkClass}>
          &larr; Rubrics
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <h1 className="sr-only">{draft.name.trim() || "Rubric"}</h1>
            <input value={draft.name} onChange={(e) => change({ ...draft, name: e.target.value })} aria-label="Rubric name" maxLength={200} size={Math.min(Math.max(draft.name.length, 12), 48)} aria-invalid={draft.name.trim() ? undefined : true} className="title-input" />
            <SaveStatusPill />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen("share")}>
              Share or copy
            </button>
            <button type="button" className={secondaryButtonClass} disabled={!now.rubric} onClick={() => setOpen("see")}>
              See it as a student
            </button>
          </div>
        </div>
      </PageTop>
      <div className="space-y-4">
        {live.length > 0 && (
          <div className="message message-info flex-wrap" data-testid="rubric-used">
            <p className="min-w-0 flex-1">
              <span className="font-semibold">Used on {where}.</span> {live.length === 1 ? "It keeps its own copy, so changes here don’t change it." : "Each one keeps its own copy, so changes here don’t change them."}
            </p>
            <button
              type="button"
              className={`${smallSecondaryButtonClass} shrink-0`}
              disabled={updating || saving}
              onClick={() =>
                startUpdate(async () => {
                  const r = await updateRubricUses(courseId, item.id);
                  toast({ message: r.error ?? `Updated ${where}. Scores already given stay as they are.` });
                  if (!r.error) {
                    setChanged(false);
                    router.refresh();
                  }
                })
              }
            >
              {updating ? "Updating…" : live.length === 1 ? (changed ? "Update it now" : "Update it as well") : changed ? `Update those ${live.length} now` : `Update those ${live.length} as well`}
            </button>
          </div>
        )}
        {save.error && (
          <Message kind="bad" role="alert" testId="rubric-problem">
            Not saved: {save.error}
          </Message>
        )}
        <RubricEditor draft={draft} onChange={change} />
      </div>
      {open === "share" && (
        <ShareRubric
          rubric={{ ...item, rubric: now.rubric ?? item.rubric }}
          classes={classes}
          teachers={teachers}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      )}
      {open === "see" && now.rubric && (
        <PopUp size="wide" title="How it’s scored" onClose={() => setOpen(null)}>
          <p className="mb-2 text-sm text-slate-600">What students see before they start. {rubricLine(now.rubric)}.</p>
          <div className="panel">
            <RubricToRead rubric={now.rubric} />
          </div>
        </PopUp>
      )}
    </>
  );
}

export function NewRubricPage({ courseId, start }: { courseId: string; start: RubricStart }) {
  const form = useNewRubric(start);
  const [error, setError] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  const router = useRouter();
  const create = () => {
    const made = form.make();
    if (!made.rubric) return setError(newRubricProblem(made));
    setError(null);
    begin(async () => {
      const r = await reach(createRubric(courseId, made.rubric, form.keep ? form.start : null));
      if (r.error !== undefined) setError(r.error);
      else router.push(rubricPath(courseId, r.value));
    });
  };
  return (
    <>
      <PageTop>
        <Link href={rubricsPath(courseId)} className={backLinkClass}>
          &larr; Rubrics
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h1 className="page-title">New rubric</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={rubricsPath(courseId)} className={secondaryButtonClass}>
              Cancel
            </Link>
            <button type="button" className={primaryButtonClass} disabled={pending} onClick={create}>
              {pending ? "Creating…" : "Create rubric"}
            </button>
          </div>
        </div>
      </PageTop>
      {error && (
        <Message kind="bad" role="alert" className="mb-4">
          {error}
        </Message>
      )}
      <NewRubricFields form={form} />
    </>
  );
}
