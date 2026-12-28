"use client";

import { reach } from "@/app/ui/reach";
import { useEffect, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { createPortal } from "react-dom";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { RubricEditor } from "@/app/ui/rubric/editor";
import { NewRubricFields, newRubricProblem, useNewRubric } from "@/app/ui/rubric/new-rubric";
import { RubricToRead } from "@/app/ui/rubric/view";
import { copyRubric, createRubric, rubricChoices } from "@/lib/rubric-actions";
import type { RubricChoice, RubricChoices } from "@/lib/rubric-data";
import { fromDraft, rubricLine, rubricTotal, toDraft, type Rubric, type RubricStart } from "@/lib/rubric";

// Putting a rubric on a hand-in or a question (docs/rubrics-design.md).
// These open over a form, so they're drawn at the end of the page: Enter in
// one of their boxes must not send the form behind.

const overPage = (popUp: React.ReactNode) => createPortal(popUp, document.body);

type Picked = { rubric: Rubric; id: string | null };

/** "Pick a rubric": this class's, the teacher's other classes', other teachers', or a new one. */
export function PickRubric({ courseId, current, scoredOnly = false, changeNote, onPick, onClose }: { courseId: string; current: string | null; /** Leave out rubrics without points. */ scoredOnly?: boolean; changeNote?: (r: Rubric) => string | null; onPick: (picked: Picked) => void; onClose: () => void }) {
  const [choices, setChoices] = useState<RubricChoices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  useEffect(() => {
    let gone = false;
    rubricChoices(courseId)
      .then((r) => {
        if (gone) return;
        if (r.error !== undefined) setError(r.error);
        else setChoices(r.value);
      })
      .catch(() => !gone && setError("Couldn't load your rubrics. Check your connection and try again."));
    return () => {
      gone = true;
    };
  }, [courseId]);
  if (making && choices) return overPage(<MakeRubric courseId={courseId} start={choices.start} onBack={() => setMaking(false)} onClose={onClose} onMade={onPick} />);
  return overPage(<Pick {...{ courseId, current, scoredOnly, changeNote, onPick, onClose, choices, loadError: error }} onMake={() => setMaking(true)} />);
}

function Pick({
  courseId,
  current,
  scoredOnly,
  changeNote,
  onPick,
  onClose,
  choices,
  loadError,
  onMake,
}: {
  courseId: string;
  current: string | null;
  scoredOnly: boolean;
  changeNote?: (r: Rubric) => string | null;
  onPick: (picked: Picked) => void;
  onClose: () => void;
  choices: RubricChoices | null;
  loadError: string | null;
  onMake: () => void;
}) {
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<string | null>(current);
  const [seeing, setSeeing] = useState<RubricChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown = (list: RubricChoice[]) =>
    list.filter((c) => (!scoredOnly || (c.rubric.scoring === "points" && rubricTotal(c.rubric) > 0)) && `${c.rubric.name} ${c.from ?? ""}`.toLowerCase().includes(find.trim().toLowerCase()));
  const groups: [string, RubricChoice[]][] = choices ? [["This class", shown(choices.here)], ["Your other classes", shown(choices.classes)], ["From other teachers", shown(choices.teachers)]] : [];
  const all = groups.flatMap(([, list]) => list);
  const choice = all.find((c) => c.id === picked) ?? null;
  const note = choice && changeNote?.(choice.rubric);
  const use = (c: RubricChoice) =>
    start(async () => {
      setError(null);
      if (choices!.here.some((x) => x.id === c.id)) return onPick({ rubric: c.rubric, id: c.id });
      // From somewhere else: this class gets its own copy.
      const r = await copyRubric(courseId, c.id, [courseId]);
      if (r.error !== undefined) setError(r.error);
      else onPick({ rubric: c.rubric, id: r.value[0] ?? null });
    });
  const pickButton = (c: RubricChoice | null) => (
    <button type="button" className={primaryButtonClass} disabled={!c || pending} onClick={() => c && use(c)}>
      {pending ? "Adding…" : "Use this rubric"}
    </button>
  );
  const problem = error ?? loadError;
  if (seeing) {
    return (
      <PopUp
        key="see"
        size="wide"
        title={seeing.rubric.name}
        testId="pick-rubric"
        onClose={() => setSeeing(null)}
        strip={
          <>
            <button type="button" className={secondaryButtonClass} onClick={() => setSeeing(null)}>
              Back to the list
            </button>
            {pickButton(seeing)}
          </>
        }
      >
        <p className="mb-2 text-sm text-slate-600">{[seeing.from, rubricLine(seeing.rubric)].filter(Boolean).join(" · ")}</p>
        <div className="panel">
          <RubricToRead rubric={seeing.rubric} />
        </div>
        {error && <Message kind="bad" role="alert" className="mt-3">{error}</Message>}
      </PopUp>
    );
  }
  return (
    <PopUp
      key="pick"
      title="Pick a rubric"
      testId="pick-rubric"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} disabled={!choices} onClick={onMake}>
            Make a new one
          </button>
          {pickButton(choice)}
        </>
      }
    >
      <div className="text-sm">
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a rubric" placeholder="Find a rubric" className="box-input block w-full px-3" />
        {problem ? (
          <Message kind="bad" role="alert" className="mt-3">
            {problem}
          </Message>
        ) : !choices ? (
          <p className="mt-3 text-slate-600" role="status">
            Getting your rubrics…
          </p>
        ) : all.length === 0 ? (
          <p className="mt-3 text-slate-700">{find ? "No rubric matches that." : "You have no rubrics yet. Make a new one, and it’s kept in this class for next time."}</p>
        ) : (
          <div className="panel mt-3 overflow-hidden">
            {groups.map(
              ([title, list]) =>
                list.length > 0 && (
                  <section key={title}>
                    <h3 className="border-b border-itemline bg-weekgray px-3 py-1.5 text-sm font-bold text-navy shadow-[inset_0_-2px_0_var(--color-accent-600)]">{title}</h3>
                    <ul className="divide-y divide-slate-200">
                      {list.map((c) => (
                        <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                            <input type="radio" name="pick-rubric" checked={picked === c.id} onChange={() => setPicked(c.id)} />
                            <span className="min-w-0">
                              <span className="block font-semibold text-slate-900">{c.rubric.name}</span>
                              <span className="block text-slate-600">{[c.from, rubricLine(c.rubric)].filter(Boolean).join(" · ")}</span>
                            </span>
                          </label>
                          <button type="button" className={smallSecondaryButtonClass} aria-label={`See ${c.rubric.name}`} onClick={() => setSeeing(c)}>
                            See it
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ),
            )}
          </div>
        )}
        {note && (
          <p className="mt-3 text-slate-700" role="status">
            {note}
          </p>
        )}
      </div>
    </PopUp>
  );
}

function MakeRubric({ courseId, start, onBack, onClose, onMade }: { courseId: string; start: RubricStart; onBack: () => void; onClose: () => void; onMade: (picked: Picked) => void }) {
  const form = useNewRubric(start);
  const [error, setError] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  const make = () => {
    const made = form.make();
    if (!made.rubric) return setError(newRubricProblem(made));
    setError(null);
    begin(async () => {
      const r = await reach(createRubric(courseId, made.rubric, form.keep ? form.start : null));
      if (r.error !== undefined) setError(r.error);
      else onMade({ rubric: made.rubric, id: r.value });
    });
  };
  return (
    <PopUp
      key="make"
      size="wide"
      title="New rubric"
      testId="make-rubric"
      onClose={onClose}
      strip={
        <>
          {error && (
            <p role="alert" className="mr-auto text-sm font-semibold text-red-800">
              {error}
            </p>
          )}
          <button type="button" className={secondaryButtonClass} onClick={onBack}>
            Back
          </button>
          <button type="button" className={primaryButtonClass} disabled={pending} onClick={make}>
            {pending ? "Creating…" : "Create and use it"}
          </button>
        </>
      }
    >
      <NewRubricFields form={form} narrow />
      <p className="mt-3 text-sm text-slate-700">It’s kept in this class’s rubrics too, for next time.</p>
    </PopUp>
  );
}

/** "Change it": this work's own copy, in the editor. */
export function ChangeRubric({ rubric, what, scoredOnly = false, onSave, onClose }: { rubric: Rubric; what: "hand-in" | "question"; scoredOnly?: boolean; onSave: (r: Rubric) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(() => toDraft(rubric));
  const [error, setError] = useState<string | null>(null);
  return overPage(
    <PopUp
      size="wide"
      title={`Change “${rubric.name}”`}
      testId="change-rubric"
      onClose={onClose}
      strip={
        <>
          {error && (
            <p role="alert" className="mr-auto text-sm font-semibold text-red-800">
              {error}
            </p>
          )}
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            onClick={() => {
              const made = fromDraft(draft);
              if (made.rubric) onSave(made.rubric);
              else setError(made.problem);
            }}
          >
            Use these changes
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-700">This changes the rubric on this {what} only. The one in your class’s rubrics stays as it is.</p>
      <RubricEditor
        draft={draft}
        stacked
        questionOnly={scoredOnly}
        onChange={(next) => {
          setError(null);
          setDraft(next);
        }}
      />
    </PopUp>,
  );
}

/** The rubric in use, with what can be done to it. */
export function RubricCard({ rubric, disabled, onChange, onAnother, onRemove }: { rubric: Rubric; disabled: boolean; onChange: () => void; onAnother: () => void; onRemove?: () => void }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border border-box px-4 py-3 text-sm" data-testid="rubric-card">
      <p className="min-w-0">
        <span className="block font-semibold text-slate-900">{rubric.name}</span>
        <span className="text-slate-600">{rubricLine(rubric)}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={smallSecondaryButtonClass} disabled={disabled} onClick={onChange}>
          Change it
        </button>
        <button type="button" className={smallSecondaryButtonClass} disabled={disabled} onClick={onAnother}>
          Use another
        </button>
        {onRemove && (
          <button type="button" className="btn btn-small btn-remove" disabled={disabled} onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
