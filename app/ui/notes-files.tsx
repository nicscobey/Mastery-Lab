"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message, MessageIcon } from "@/app/ui/message";
import { openHere, PopUp } from "@/app/ui/pop-up";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import { useTransition } from "@/app/ui/use-transition";
import { editUrl, partStatus, PARTS, readGoogleLink, type GoogleFile, type NotesFile, type NotesPart, type PartName, type Sharing } from "@/lib/notes";
import { checkGoogleLink, newMadeNotes, newNotes, saveNotesPart, type PartChoice } from "@/lib/notes-actions";
import { notesPath } from "@/lib/paths";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { LINK_TITLE_MAX, titleFromFileName } from "@/lib/unit-links";

// Choosing a teacher's own files for notes (docs/notes-design.md): a pasted
// Google link, checked as soon as it's there, or a file uploaded here. In
// "+ New → Notes", and for "Use a different file" on the notes' page.

/** What's in one part's box. */
type Slot = { link: string; google: GoogleFile | null; sharing: Sharing | null; school: boolean; checking: boolean; problem: string | null; file: NotesFile | null; uploading: boolean };
const EMPTY: Slot = { link: "", google: null, sharing: null, school: false, checking: false, problem: null, file: null, uploading: false };

const choiceOf = (s: Slot): PartChoice | null => (s.file ? { fileId: s.file.id } : s.google ? { link: s.link, school: s.school } : null);
const blank = (s: Slot) => !s.file && !s.link.trim();

/** How to share a file in Google. */
export const GOOGLE_STEPS: ReactNode[] = [
  <>
    Open it and press <b>Share</b>.
  </>,
  <>
    Under <b>General access</b>, pick <b>Anyone with the link</b>.
  </>,
];

/** Green or yellow, with what it means for students. */
export function StatusLine({ status, testId }: { status: { kind: "good" | "warn"; text: string }; testId: string }) {
  return (
    <p className={`mt-1.5 flex items-start gap-1.5 text-sm font-semibold ${status.kind === "good" ? "text-[#00572a]" : "text-[#573a00]"}`} data-testid={testId}>
      <MessageIcon kind={status.kind} className="mt-px size-4" />
      <span>{status.text}</span>
    </p>
  );
}
export function PartStatus({ part }: { part: Pick<NotesPart, "part" | "google" | "file" | "sharing" | "school"> }) {
  return <StatusLine status={partStatus(part)} testId={`notes-status-${part.part}`} />;
}

/** The steps that let students open something kept on another site, and the other ways round it. */
export function ShareHelp({
  site,
  steps,
  href,
  checking,
  school,
  onCheck,
  onSchool,
  onUpload,
}: {
  /** "Google", "YouTube". */
  site: string;
  steps: ReactNode[];
  href: string;
  checking: boolean;
  school: boolean;
  onCheck: () => void;
  /** Left out for a site where nothing is shared with a school. */
  onSchool?: (school: boolean) => void;
  onUpload?: () => void;
}) {
  return (
    <div className="mt-2.5 rounded-lg border border-box p-3.5 text-sm" data-testid="share-help">
      <p className="font-semibold text-navy">To fix it in {site}</p>
      <ol className="mt-1 list-decimal space-y-0.5 pl-5">
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
        <li>
          Come back here and press <b>Check again</b>.
        </li>
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={href} target="_blank" rel="noopener noreferrer" className={smallSecondaryButtonClass}>
          Open it in {site}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        <button type="button" onClick={onCheck} disabled={checking} aria-busy={checking} className={smallSecondaryButtonClass}>
          {checking ? "Checking…" : "Check again"}
        </button>
        {onUpload && (
          <button type="button" onClick={onUpload} className={smallSecondaryButtonClass}>
            Upload a PDF of it instead
          </button>
        )}
      </div>
      {onSchool && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-2 border-t border-slate-300 pt-2.5">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={school} onChange={(e) => onSchool(e.target.checked)} />
          <span>It’s shared with everyone at my school. STEMwise can’t check that, so try it with a student.</span>
        </label>
      )}
    </div>
  );
}

/** One part: paste a link, or upload a file. */
function PartField({ part, slot, onSlot, openFirst }: { part: PartName; slot: Slot; onSlot: (change: (now: Slot) => Slot) => void; openFirst?: boolean }) {
  const id = useId();
  const { label, about } = PARTS.find((p) => p.id === part)!;
  const picker = useRef<HTMLInputElement>(null);
  const { upload, uploading } = useFileUploads();

  const check = async (link: string) => {
    onSlot((s) => ({ ...s, checking: true }));
    const r = await checkGoogleLink(link).catch(() => ({ error: "Couldn’t reach STEMwise. Check your connection." }));
    // Typed over since: that link has its own check.
    onSlot((s) => (s.link !== link ? s : "error" in r ? { ...s, checking: false, problem: r.error } : { ...s, checking: false, google: r.google, sharing: r.sharing }));
  };
  const type = (link: string) => {
    const r = link.trim() ? readGoogleLink(link) : null;
    const google = r && "google" in r ? r.google : null;
    onSlot(() => ({ ...EMPTY, link, google }));
    if (google) void check(link);
  };
  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    onSlot((s) => ({ ...s, uploading: true, problem: null }));
    const r = await upload(chosen);
    onSlot((s) => ("problem" in r ? { ...s, uploading: false, problem: r.problem } : { ...EMPTY, file: { id: r.file.id, name: r.file.name, mime: r.file.mime, bytes: r.file.bytes } }));
  };
  const status = slot.file || (slot.google && slot.sharing) ? { part, google: slot.google, file: slot.file, sharing: slot.sharing, school: slot.school } : null;

  return (
    <div className="border-t border-slate-300 py-3.5 first:border-t-0 first:pt-0" data-testid={`notes-part-${part}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <label htmlFor={`${id}-link`} className="font-bold text-navy">
          {label}
        </label>
        <button type="button" onClick={() => picker.current?.click()} disabled={uploading.length > 0} className="min-h-8 text-sm font-semibold text-navy underline underline-offset-2">
          Upload a file instead<span className="sr-only"> for {label}</span>
        </button>
      </div>
      <p id={`${id}-about`} className="text-sm text-slate-600">
        {about}
      </p>
      <input ref={picker} type="file" tabIndex={-1} aria-hidden className="hidden" onChange={(e) => (void choose(e.target.files?.[0]), (e.target.value = ""))} data-testid={`notes-upload-${part}`} />
      {uploading.length > 0 ? (
        <p className="mt-2 text-sm" role="status">
          Uploading {uploading[0].name}… {uploading[0].percent}%
        </p>
      ) : slot.file ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="[overflow-wrap:anywhere]">
            <b>{slot.file.name}</b> · {fileKindText(slot.file.mime)} · {fileSizeText(slot.file.bytes)}
          </span>
          <button type="button" onClick={() => onSlot(() => EMPTY)} className="min-h-8 font-semibold text-navy underline underline-offset-2">
            Paste a link instead
          </button>
        </p>
      ) : (
        <input
          id={`${id}-link`}
          value={slot.link}
          onChange={(e) => type(e.target.value)}
          // Halfway through typing isn't wrong yet.
          onBlur={() => {
            const r = slot.link.trim() ? readGoogleLink(slot.link) : null;
            if (r && "error" in r) onSlot((s) => ({ ...s, problem: r.error }));
          }}
          ref={openFirst ? openHere : undefined}
          inputMode="url"
          autoComplete="off"
          aria-describedby={`${id}-about ${id}-status`}
          aria-invalid={slot.problem !== null || undefined}
          placeholder="Paste the link from Google Drive"
          className={inputClass}
        />
      )}
      <div id={`${id}-status`} role="status">
        {slot.checking && !slot.sharing ? <p className="mt-1.5 text-sm">Checking with Google…</p> : status && <PartStatus part={status} />}
        {slot.problem && <p className="mt-1.5 text-sm font-semibold text-red-700">{slot.problem}</p>}
      </div>
      {status && slot.google && (partStatus(status).fix || slot.school) && (
        <ShareHelp site="Google" steps={GOOGLE_STEPS} href={editUrl(slot.google)} checking={slot.checking} school={slot.school} onCheck={() => void check(slot.link)} onSchool={(school) => onSlot((s) => ({ ...s, school }))} onUpload={() => picker.current?.click()} />
      )}
      {part === "slides" && slot.file && !/^(application\/pdf|image\/)/.test(slot.file.mime) && (
        <p className="mt-1.5 text-sm">Present will download this file to open on your computer. A PDF opens right away.</p>
      )}
      {part !== "slides" && slot.file && !/^(application\/pdf|image\/)/.test(slot.file.mime) && <p className="mt-1.5 text-sm">Students will download this file to open it. A PDF opens right on the page.</p>}
    </div>
  );
}

/** "+ New → Notes": your own slides, handout and answer key. */
export function AddNotes({ courseId, unitId, unitTitle, onDone, onAdded }: { courseId: string; unitId: string | null; unitTitle: string; onDone: () => void; onAdded: (title: string) => void }) {
  const router = useRouter();
  const [make, setMake] = useState(false);
  const [title, setTitle] = useState("");
  const [slots, setSlots] = useState<Record<PartName, Slot>>({ slides: EMPTY, student: EMPTY, finished: EMPTY });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const uploading = PARTS.some((p) => slots[p.id].uploading);
  const add = () => {
    const wrong = PARTS.find((p) => !blank(slots[p.id]) && !choiceOf(slots[p.id]));
    if (!title.trim()) return setError("Give the notes a name.");
    if (make) {
      setError(null);
      return start(async () => {
        const r = await newMadeNotes(courseId, unitId, title);
        if (r.error || !r.id) return setError(r.error ?? "Couldn’t add them. Try again.");
        router.push(notesPath(courseId, r.id));
        onDone();
      });
    }
    if (wrong) return setError(`${wrong.label}: that link can’t be used. Fix it, or leave it empty.`);
    if (PARTS.every((p) => blank(slots[p.id]))) return setError("Add at least one file.");
    setError(null);
    start(async () => {
      const r = await newNotes(courseId, unitId, title, Object.fromEntries(PARTS.flatMap((p) => (choiceOf(slots[p.id]) ? [[p.id, choiceOf(slots[p.id])]] : []))));
      if (r.error) return setError(r.error);
      onAdded(title.trim());
      onDone();
    });
  };
  return (
    <PopUp
      title="New notes"
      onClose={onDone}
      testId="add-notes"
      strip={
        <>
          <button type="button" onClick={onDone} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={add} disabled={pending || uploading} aria-busy={pending} className={primaryButtonClass} data-testid="add-notes-save">
            {pending ? "Adding…" : make ? "Start the slides" : unitId ? `Add to ${/^(unit|chapter|module|topic)\s+\S+?(?=\s*[:.–-]\s)/i.exec(unitTitle)?.[0] ?? "the unit"}` : "Add notes"}
          </button>
        </>
      }
    >
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">How do you want to make them?</legend>
        {[
          { made: false, label: "Use my own files", about: "Slides and notes pages you already have, from Google Drive or your computer." },
          { made: true, label: "Make them here", about: "Write the slides in STEMwise. The handout and answer key make themselves." },
        ].map((x) => (
          <label key={x.label} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 ${make === x.made ? "border-navy bg-gray" : "border-box"}`}>
            <input type="radio" name="notes-how" className="mt-1" checked={make === x.made} onChange={() => (setError(null), setMake(x.made))} />
            <span>
              <b className="block text-navy">{x.label}</b>
              <span className="text-sm">{x.about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="mt-3">
        Goes in: <b>{unitTitle}</b>
      </p>
      <label className="mt-3 mb-4 block font-bold text-navy">
        Name
        <input value={title} maxLength={LINK_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} ref={openHere} placeholder="What students will see, e.g. Parts of a cell" className={`${inputClass} font-normal`} data-testid="notes-name" />
      </label>
      {!make && PARTS.map((p) => (
        <PartField
          key={p.id}
          part={p.id}
          slot={slots[p.id]}
          onSlot={(change) => {
            const next = change(slots[p.id]);
            setError(null);
            if (next.file && !title.trim()) setTitle(titleFromFileName(next.file.name));
            setSlots((all) => ({ ...all, [p.id]: change(all[p.id]) }));
          }}
        />
      ))}
      <p className="border-t border-slate-300 pt-3 text-sm text-slate-600">{make ? "Students get a handout with blanks to fill in, and the answer key when you give it to their period. The notes start hidden from students." : "Only have one or two of these? Leave the rest empty. Have recordings? Add them on the notes’ own page afterwards. The notes start hidden from students."}</p>
      {error && (
        <Message kind="bad" role="alert" className="mt-3">
          <p>{error}</p>
        </Message>
      )}
    </PopUp>
  );
}

/** "Use a different file", or the first one for a part left empty. `opensNow`: who gets it as soon as it's added. */
export function ChangePart({ courseId, noteId, part, isNew, opensNow, onClose }: { courseId: string; noteId: string; part: PartName; isNew: boolean; opensNow: string; onClose: () => void }) {
  const [slot, setSlot] = useState<Slot>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => {
    const choice = choiceOf(slot);
    if (!choice) return setError("Paste a link from Google Drive, or upload a file.");
    setError(null);
    start(async () => {
      const r = await saveNotesPart(courseId, noteId, part, choice);
      if (r.error) setError(r.error);
      else onClose();
    });
  };
  return (
    <PopUp
      title={isNew ? "Add a file" : "Use a different file"}
      onClose={onClose}
      testId="change-part"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={pending || slot.uploading} aria-busy={pending} className={primaryButtonClass} data-testid="change-part-save">
            {pending ? "Saving…" : "Use this file"}
          </button>
        </>
      }
    >
      <PartField part={part} slot={slot} onSlot={(change) => (setError(null), setSlot(change))} openFirst />
      {opensNow && <p className="mt-1 text-sm">{opensNow}</p>}
      {error && (
        <Message kind="bad" role="alert">
          <p>{error}</p>
        </Message>
      )}
    </PopUp>
  );
}
