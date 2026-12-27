"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Caret } from "@/app/ui/caret";
import { PopUp } from "@/app/ui/pop-up";
import { newQuestionPath } from "@/lib/paths";
import { backParam, KIND_GROUPS, KIND_LABEL, type QuestionBack, type QuestionKind } from "@/lib/question-types";

// "Choose a question type" (docs/review/question-types.md, part 4): one
// pop-up for every place a question is written. Practice checks itself, so
// kinds a teacher grades are listed there but can't be picked.

const ICON: Record<QuestionKind, React.ReactNode> = {
  choice: (
    <>
      <circle cx="4" cy="5" r="1.800"/><circle cx="4" cy="11" r="1.800" fill="currentColor"/><path d="M8.500 5H14M8.500 11H14"/>
    </>
  ),
  truefalse: (
    <>
      <path d="M1.500 8.500l2 2 3.500-4.500M10 6l4 4M14 6l-4 4"/>
    </>
  ),
  choices: (
    <>
      <path d="M2 3h4v4H2zM2 9.500h4v4H2zM9 5h5M9 11.500h5"/>
    </>
  ),
  number: (
    <>
      <path d="M6 2.500L4.500 13.500M11.500 2.500L10 13.500M2.500 6h11.500M2 10h11.500"/>
    </>
  ),
  blanks: (
    <>
      <path d="M1.500 5h4M10.500 5h4M1.500 11h13"/><path d="M6 3h4v4H6z"/>
    </>
  ),
  match: <path d="M2 4h3.500M10.500 11h3.500M2 11h3.500M10.500 4h3.500M6 4l4 7M6 11l4-7" />,
  order: <path d="M7 3.500h7M7 8h7M7 12.500h7M3 2.500v11M1.500 11.500l1.500 2 1.500-2" />,
  sort: <path d="M1.500 3h5.500v10H1.500zM9 3h5.500v10H9zM3 6h2.500M10.500 6H13M3 9h2.500" />,
  click: (
    <>
      <path d="M1.500 2.500h13v11h-13zM1.500 10l3.500-3 3 3 2-2 4.500 4" /><circle cx="11" cy="5.500" r="1" />
    </>
  ),
  written: <path d="M2 3.500h12M2 7h12M2 10.500h7" />,
  paper: <path d="M4 2h6l3 3v9H4zM6.500 8h4M6.500 11h4" />,
};

export function KindIcon({ kind }: { kind: QuestionKind }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-6 shrink-0">
      {ICON[kind]}
    </svg>
  );
}

export function KindChooser({
  title,
  onPick,
  onClose,
  practice = false,
  children,
}: {
  title: string;
  /** For a practice: the kinds a teacher grades can't be picked. */
  practice?: boolean;
  onPick: (kind: QuestionKind) => void;
  onClose: () => void;
  /** Under the kinds: other ways to add a question. */
  children?: React.ReactNode;
}) {
  return (
    <PopUp title={title} onClose={onClose} size="wide" testId="kind-chooser">
      <div className="space-y-5">
        {KIND_GROUPS.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3 className="font-semibold text-slate-900">{group.title}</h3>
            {practice && group.graded && <p className="text-sm text-slate-600">Only in quizzes and tests, because practice checks itself.</p>}
            <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.kinds.map((k) => (
                <button key={k.kind} type="button" disabled={practice && group.graded} onClick={() => onPick(k.kind)} className="kind-card" data-testid={`answer-type-${k.kind}`}>
                  <KindIcon kind={k.kind} />
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-900">{k.label}</span>
                    <span className="block text-sm text-slate-600">{k.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {children}
      </div>
    </PopUp>
  );
}

/** In the editor: the kind it is, and a way to change it. */
export function KindField({ kind, onChange, startOpen = false, practice = false }: { kind: QuestionKind; onChange: (kind: QuestionKind) => void; startOpen?: boolean; practice?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div>
      <span className="block text-sm font-medium text-slate-700" id="answer-type-label">
        Answer type
      </span>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" className="btn btn-plain" aria-haspopup="dialog" aria-describedby="answer-type-label" onClick={() => setOpen(true)} data-testid="answer-type" data-kind={kind}>
          <KindIcon kind={kind} />
          {KIND_LABEL[kind]}
          <Caret />
        </button>
        <span className="text-sm text-slate-600">Changing it keeps your question. Until you save, you can change it back and your answers are still there.</span>
      </div>
      {open && (
        <KindChooser
          title={startOpen ? "Choose a question type" : "Change the answer type"}
          practice={practice}
          onClose={() => setOpen(false)}
          onPick={(k) => {
            setOpen(false);
            onChange(k);
          }}
        />
      )}
    </div>
  );
}

/** "+ Add question" for a skill: choose its kind, then write it on its own page. */
export function AddQuestionButton({
  courseId,
  skill,
  back = null,
  label = "+ Add question",
  className = "btn btn-small btn-plain",
}: {
  courseId: string;
  skill: { id: string; title: string };
  back?: QuestionBack | null;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" aria-label={back ? `${label.replace("+ ", "")} to ${skill.title}` : undefined} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <KindChooser
          title={`Add a question to ${skill.title}`}
          practice={back?.kind === "practice"}
          onClose={() => setOpen(false)}
          onPick={(kind) => {
            setOpen(false);
            router.push(newQuestionPath(courseId, skill.id, { type: kind, back: backParam(back) }));
          }}
        />
      )}
    </>
  );
}
