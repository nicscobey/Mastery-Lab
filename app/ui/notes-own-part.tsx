"use client";

import type { ReactNode } from "react";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { GoogleFrame } from "@/app/ui/google-frame";
import { GOOGLE_STEPS, PartStatus, ShareHelp } from "@/app/ui/notes-files";
import { editUrl, googleKind, notesFilePath, partStatus, type NotesPart, type PartName } from "@/lib/notes";
import { fileKindText, fileSizeText } from "@/lib/rich-render";

// A teacher's own slides, handout or answer key in the notes' view
// (docs/notes-design.md): as big as there's room for, in Google's or the
// browser's own viewer, with what to do about it over it.

type Props = {
  noteId: string;
  id: PartName;
  label: string;
  about: string;
  part: NotesPart | undefined;
  canEdit: boolean;
  pending: boolean;
  /** Over the answer key: who has it, and giving it. */
  who: ReactNode;
  /** No answer key, but a video that comes with one. */
  videoOnly: boolean;
  onCheck: (school?: boolean) => void;
  onChange: () => void;
  onTakeOut?: () => void;
  /** Back to the page STEMwise makes from the slides. */
  onMade?: () => void;
};

const BIG = "h-[max(24rem,calc(100dvh-9rem))] w-full rounded-md border border-box bg-white";

export function OwnPart({ noteId, id, label, about, part: p, canEdit, pending, who, videoOnly, onCheck, onChange, onTakeOut, onMade }: Props) {
  if (!p)
    return (
      <div className="panel space-y-3 p-5 text-sm" data-testid={`notes-card-${id}`}>
        <p className="text-slate-600">{about} Not added.</p>
        {videoOnly && (
          <>
            <p>Your video with the answers opens when you give students the answer key.</p>
            <div className="flex flex-wrap items-center gap-3">{who}</div>
          </>
        )}
        {canEdit && (
          <button type="button" className={smallSecondaryButtonClass} onClick={onChange}>
            Add a file<span className="sr-only"> for {label}</span>
          </button>
        )}
      </div>
    );
  const { google, file } = p;
  const away = <span className="sr-only"> (opens in a new tab)</span>;
  return (
    <div className="space-y-3 text-sm" data-testid={`notes-card-${id}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-60 flex-1">
          <p className="font-semibold [overflow-wrap:anywhere] text-slate-900">{google ? googleKind(google) : file ? `${file.name} · ${fileKindText(file.mime)} · ${fileSizeText(file.bytes)}` : "File"}</p>
          <PartStatus part={p} />
        </div>
        {who}
        <div className="flex flex-wrap gap-2">
          {(google || file) && (
            <a href={google ? editUrl(google) : notesFilePath(noteId, id)} target="_blank" rel="noopener noreferrer" className={smallSecondaryButtonClass}>
              {google ? "Open in Google" : "Open"}
              {away}
            </a>
          )}
          {canEdit && (
            <button type="button" className={smallSecondaryButtonClass} onClick={onChange}>
              Use a different file<span className="sr-only"> for {label}</span>
            </button>
          )}
          {canEdit && onMade && (
            <button type="button" className={smallSecondaryButtonClass} disabled={pending} onClick={onMade} data-testid="use-made">
              Use the one STEMwise makes
            </button>
          )}
          {canEdit && onTakeOut && (
            <button type="button" className="btn btn-small btn-remove" onClick={onTakeOut}>
              Take out<span className="sr-only"> the {label.toLowerCase()}</span>
            </button>
          )}
        </div>
      </div>
      {canEdit && google && partStatus(p).fix && <ShareHelp site="Google" steps={GOOGLE_STEPS} href={editUrl(google)} checking={pending} school={p.school} onCheck={() => onCheck()} onSchool={onCheck} />}
      {google && p.sharing === "open" ? (
        <GoogleFrame google={google} title={`${label}, as Google shows it`} className={BIG} />
      ) : google ? (
        <p className="flex h-40 items-center justify-center rounded-md border border-box bg-gray px-6 text-center text-slate-600">No picture here, because this file isn’t shared.</p>
      ) : file?.mime === "application/pdf" ? (
        <iframe src={notesFilePath(noteId, id)} title={`${label}: ${file.name}`} className={BIG} />
      ) : file?.mime.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element -- the teacher's stored file, shown as it is
        <img src={notesFilePath(noteId, id)} alt={`${label}: ${file.name}`} className="mx-auto max-w-full rounded-md border border-box" />
      ) : file ? (
        <p className="empty-state px-5 py-6">This kind of file can’t show here. Press Open to see it, or use a PDF.</p>
      ) : null}
    </div>
  );
}
