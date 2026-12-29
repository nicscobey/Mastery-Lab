"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { MoreMenu } from "@/app/ui/assessment-after";
import { Card } from "@/app/ui/card";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { GoogleFrame } from "@/app/ui/google-frame";
import { Message } from "@/app/ui/message";
import { ChangePart, GOOGLE_STEPS, PartStatus, ShareHelp } from "@/app/ui/notes-files";
import { AnswerKeyButtons, AnswerKeyPopUp, PeriodsButton, PeriodsPopUp, PresentButton } from "@/app/ui/notes-give";
import { MadeNotes } from "@/app/ui/made-notes";
import { VideosCard } from "@/app/ui/notes-videos-card";
import { SavedCheck, SaveStatusProvider, useAutosave } from "@/app/ui/save-status";
import { ToastProvider } from "@/app/ui/toast";
import { useTransition } from "@/app/ui/use-transition";
import { editUrl, forStudents as hasForStudents, givenWords, googleKind, hasAnswers, hasHandout, NOBODY, notYetWords, periodNames, notesFilePath, PARTS, partStatus, presentHref, removedNotes, seenWords, whoIsSet, type NotesPart, type NotesVideo, type PartName } from "@/lib/notes";
import { checkNotesPart, renameNotes, saveNotesPart, type NotesResult } from "@/lib/notes-actions";
import type { Slide } from "@/lib/made-notes";
import { classUnitsPath, studentNotesPath } from "@/lib/paths";
import { fileKindText, fileSizeText, type FileMap } from "@/lib/rich-render";
import { LINK_TITLE_MAX } from "@/lib/unit-links";
import { removeUnitNote } from "@/lib/unit-note-actions";
import { hideItems, showItems } from "@/lib/visibility-actions";

// One set of notes for its teachers (docs/notes-design.md): Present, whether
// students can see and open them, their videos, and who has the answer key.

type Props = {
  courseId: string;
  noteId: string;
  activityId: string;
  title: string;
  visible: boolean;
  /** Its unit is hidden, or shows later: students can't open anything in it. */
  unitHidden: boolean;
  parts: NotesPart[];
  videos: NotesVideo[];
  given: string[];
  waits: string[];
  periods: { id: string; label: string }[];
  /** False for a helper, and in a closed class. */
  canEdit: boolean;
  crumbs: ReactNode;
  /** Notes made in STEMwise: their slides. */
  deck?: { slides: Slide[]; files: FileMap } | null;
};

export function NotesEditor(props: Props) {
  return (
    <SaveStatusProvider>
      <ToastProvider>
        <Inner {...props} />
      </ToastProvider>
    </SaveStatusProvider>
  );
}

function Inner({ courseId, noteId, activityId, title, visible, unitHidden, parts, videos, given, waits, periods, canEdit, crumbs, deck }: Props) {
  const router = useRouter();
  const [name, setName] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState<PartName | null>(null);
  const [giving, setGiving] = useState<"answers" | "periods" | null>(null);
  const [pending, start] = useTransition();
  const nameSave = useAutosave((t: string) => renameNotes(courseId, noteId, t), { delay: 600 });

  const of = (id: PartName) => parts.find((p) => p.part === id);
  const present = presentHref(noteId, parts);
  // A file or a video that a period gets by being given the answer key.
  const answers = hasAnswers(parts, videos);
  // Slides alone are nothing for a student to open.
  const forStudents = hasForStudents(parts, videos);
  const set = whoIsSet({ waits, given }, periods);
  const who = visible ? set : NOBODY;
  const have = who.answers.length;
  // Hidden, though some periods were given it: they have it again once the notes are shown.
  const words = givenWords(who.answers, periods) || (set.answers.length > 0 ? "Hidden with these notes. Show them again, and it opens for whoever had it" : "");
  const notYet = notYetWords(who.answers, periods);
  const opensNow = have > 0 ? `${words}, so ${have === 1 ? "its" : "their"} students get this as soon as you save.` : "";

  const run = (action: () => Promise<NotesResult>) =>
    start(async () => {
      setError(null);
      const r = await action();
      if (r.error) setError(r.error);
    });
  // Every period still here waits: showing them starts with who for.
  const nobody = periods.length > 0 && set.handout.length === 0;
  const toggle = () => !visible && nobody ? setGiving("periods") : run(async () => (visible ? hideItems(courseId, [activityId], true) : showItems(courseId, [activityId], { periodIds: [], opensAt: null, dueAt: null })));
  const remove = async () => {
    if (!(await askConfirm({ message: `Remove the notes “${title}”? Students won’t see them any more.${removedNotes(Boolean(deck))}`, action: "Remove" }))) return;
    start(async () => {
      const r = await removeUnitNote(courseId, noteId);
      if (r.error) setError(r.error);
      else router.replace(classUnitsPath(courseId));
    });
  };
  const takeOut = async (part: PartName, label: string) => {
    const after = part === "finished" && have > 0 ? " Students who have it won’t see it any more." : part === "student" ? " Students won’t see it any more." : "";
    if (!(await askConfirm({ message: `Take the ${label.toLowerCase()} out of these notes?${after}`, action: "Take it out" }))) return;
    run(() => saveNotesPart(courseId, noteId, part, null));
  };

  const give = { courseId, noteId, title, periods, set, hidden: !visible, unitHidden, handout: hasHandout(parts, videos), answers };
  const giveButton = <AnswerKeyButtons {...give} />;

  return (
    <div className="space-y-4" data-testid="notes-page">
      <header className="page-top pt-3 pb-3">
        {crumbs}
        <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            {canEdit ? (
              <>
                {/* The browser tab and the way back read the page's heading. */}
                <h1 className="sr-only">{title}</h1>
                <input
                  aria-label="Name of these notes"
                  value={name}
                  maxLength={LINK_TITLE_MAX}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (e.target.value.trim()) nameSave.schedule(e.target.value);
                  }}
                  onBlur={() => (name.trim() ? nameSave.saveNow() : setName(title))}
                  className="title-input flex-1 max-sm:basis-full sm:min-w-64"
                  data-testid="notes-title"
                />
              </>
            ) : (
              <h1 className="page-title">{title}</h1>
            )}
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${visible && !unitHidden ? "bg-brand-50 text-brand-800" : "bg-slate-100 text-slate-700"}`} data-testid="notes-visible">
              Notes · {!visible ? "Hidden from students" : unitHidden ? "Students can’t see them, because their unit is hidden" : seenWords(who, periods)}
            </span>
            <SavedCheck state={nameSave.state} error={nameSave.error} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {forStudents && (
              <Link href={studentNotesPath(noteId)} className={secondaryButtonClass}>
                Preview as student
              </Link>
            )}
            {canEdit && (visible || forStudents) && (
              <button type="button" onClick={toggle} disabled={pending} aria-busy={pending} className={visible || present ? secondaryButtonClass : primaryButtonClass} data-testid="notes-show">
                {visible ? "Hide from students" : nobody ? "Show to…" : set.handout.length < periods.length ? `Show to ${periodNames(periods.filter((p) => set.handout.includes(p.id)).map((p) => p.label))}` : "Show to students"}
              </button>
            )}
            {canEdit && forStudents && <PeriodsButton {...give} />}
            {present && <PresentButton href={present} title={title} onBack={canEdit && answers && have < periods.length ? () => setGiving("answers") : undefined} />}
            {canEdit && (
              <MoreMenu>
                <button type="button" onClick={() => void remove()} className="menu-item menu-remove">
                  Remove notes
                </button>
              </MoreMenu>
            )}
          </div>
        </div>
      </header>

      {error && (
        <Message kind="bad" role="alert" testId="notes-error">
          <p>{error}</p>
        </Message>
      )}
      {!forStudents && (
        <Message kind="info">
          <p>Only you can see these notes. Add a handout, an answer key or a video to show them to students.</p>
        </Message>
      )}

      {deck ? (
        <MadeNotes courseId={courseId} noteId={noteId} title={title} deck={deck} canEdit={canEdit} give={canEdit && giveButton} given={words} notYet={notYet} />
      ) : (
      <div className="grid items-start gap-4 lg:grid-cols-3">
        {PARTS.map(({ id, label, about }) => {
          const p = of(id);
          if (!p) {
            return (
              <Card key={id} title={label}>
                <div className="p-4 text-sm" data-testid={`notes-card-${id}`}>
                  <p className="text-slate-600">{about} Not added.</p>
                  {id === "finished" && answers && (
                    <>
                      <p className="mt-1.5">Your video with the answers opens when you give students the answer key.</p>
                      {words && <Given words={words} notYet={notYet} />}
                      {canEdit && <div className="mt-3 flex flex-wrap gap-2">{giveButton}</div>}
                    </>
                  )}
                  {canEdit && (
                    <button type="button" className={`${smallSecondaryButtonClass} mt-3`} onClick={() => setChanging(id)}>
                      Add a file<span className="sr-only"> for {label}</span>
                    </button>
                  )}
                </div>
              </Card>
            );
          }
          const fix = partStatus(p).fix;
          return (
            <Card key={id} title={label}>
              <div className="p-4 text-sm" data-testid={`notes-card-${id}`}>
                {p.google && p.sharing === "open" ? (
                  <GoogleFrame google={p.google} title={`${label}, as Google shows it`} className="mb-3 h-56 w-full rounded-md border border-box bg-white" />
                ) : p.google ? (
                  <p className="mb-3 flex h-24 items-center justify-center rounded-md border border-box bg-gray px-6 text-center text-slate-600">No picture here, because this file isn’t shared.</p>
                ) : null}
                <p className="font-semibold [overflow-wrap:anywhere] text-slate-900">{p.google ? googleKind(p.google) : p.file ? `${p.file.name} · ${fileKindText(p.file.mime)} · ${fileSizeText(p.file.bytes)}` : "File"}</p>
                <PartStatus part={p} />
                {id === "finished" && words && <Given words={words} notYet={notYet} />}
                {canEdit && fix && p.google && (
                  <ShareHelp site="Google" steps={GOOGLE_STEPS} href={editUrl(p.google)} checking={pending} school={p.school} onCheck={() => run(() => checkNotesPart(courseId, noteId, id))} onSchool={(school) => run(() => checkNotesPart(courseId, noteId, id, school))} />
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {canEdit && id === "finished" && giveButton}
                  {(p.google || p.file) && (
                    <a href={p.google ? editUrl(p.google) : notesFilePath(noteId, id)} target="_blank" rel="noopener noreferrer" className={smallSecondaryButtonClass}>
                      {p.google ? "Open in Google" : "Open"}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  )}
                  {canEdit && (
                    <button type="button" className={smallSecondaryButtonClass} onClick={() => setChanging(id)}>
                      Use a different file<span className="sr-only"> for {label}</span>
                    </button>
                  )}
                  {canEdit && parts.length + videos.length > 1 && (
                    <button type="button" className="btn btn-small btn-remove" onClick={() => void takeOut(id, label)}>
                      Take out<span className="sr-only"> the {label.toLowerCase()}</span>
                    </button>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      )}

      <VideosCard courseId={courseId} noteId={noteId} videos={videos} canEdit={canEdit} given={have > 0} opensNow={opensNow} last={parts.length === 0} />

      {parts.some((p) => p.google) && (
        <Card title="Good to know">
          <div className="grid gap-x-8 gap-y-3 px-4 py-3.5 text-sm lg:grid-cols-3">
            <p>
              <b className="block text-navy">When you change a file</b>
              Change it in Google, as you always do. Everyone sees the new version the next time they open it.
            </p>
            <p>
              <b className="block text-navy">When you present</b>
              Google Slides open full screen in a new tab. {canEdit && "When you come back, STEMwise asks if students get the answer key now."}
            </p>
            <p>
              <b className="block text-navy">Next year</b>
              A copy of this class uses the same files, so a change shows in both. To keep this year’s as it is, upload a PDF.
            </p>
          </div>
        </Card>
      )}

      {changing && <ChangePart courseId={courseId} noteId={noteId} part={changing} isNew={of(changing) === undefined} opensNow={changing === "finished" && !of("finished") ? opensNow : ""} onClose={() => setChanging(null)} />}
      {giving === "answers" && <AnswerKeyPopUp {...give} onByPeriod={() => setGiving("periods")} onClose={() => setGiving(null)} />}
      {giving === "periods" && <PeriodsPopUp {...give} onClose={() => setGiving(null)} />}
    </div>
  );
}

/** "Period 2 has the answer key." "Period 3 doesn’t have it yet." */
function Given({ words, notYet }: { words: string; notYet: string }) {
  return (
    <>
      <p className="mt-1.5 font-semibold text-navy" data-testid="notes-given">
        {words}.
      </p>
      {notYet && <p data-testid="notes-not-yet">{notYet}.</p>}
    </>
  );
}
