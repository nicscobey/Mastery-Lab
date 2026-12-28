"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { cleanLinkUrl, LINK_TITLE_MAX, LINK_URL_MAX, titleFromFileName } from "@/lib/unit-links";
import { newUnitFile, newUnitLink, saveUnitLink } from "@/lib/unit-note-actions";

// Link and File items on the teacher's Units list (U3,
// docs/units-page-design.md §2): added and changed in place in the list.
// A link opens in a new tab; a file is one uploaded file (R2's storage and
// checks), opened in the browser's viewer.

const formClass = "space-y-3 bg-gray px-5 py-3";

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {text}
    </p>
  ) : null;
}

/** Title and web address fields, shared by adding and editing a link. */
function LinkFields({
  title,
  url,
  onTitle,
  onUrl,
  onEnter,
  onEscape,
  autoFocus,
}: {
  title: string;
  url: string;
  onTitle: (v: string) => void;
  onUrl: (v: string) => void;
  onEnter: () => void;
  onEscape: () => void;
  autoFocus?: boolean;
}) {
  const id = useId();
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onEnter();
    }
    if (e.key === "Escape") onEscape();
    // Space types a space here; it doesn't tick the row.
    e.stopPropagation();
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label htmlFor={`${id}-url`} className="block text-sm font-medium text-slate-700">
        Web address
        <input
          id={`${id}-url`}
          type="url"
          inputMode="url"
          autoFocus={autoFocus}
          value={url}
          maxLength={LINK_URL_MAX}
          onChange={(e) => onUrl(e.target.value)}
          onKeyDown={keys}
          placeholder="https://…"
          className={`${inputClass} mt-1`}
          data-testid="link-url"
        />
      </label>
      <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
        Title
        <input
          id={`${id}-title`}
          value={title}
          maxLength={LINK_TITLE_MAX}
          onChange={(e) => onTitle(e.target.value)}
          onKeyDown={keys}
          placeholder="What students will see, e.g. PhET: States of matter"
          className={`${inputClass} mt-1`}
          data-testid="link-title"
        />
      </label>
    </div>
  );
}

/** "+ Add → Link": a web address and a title, added hidden at the spot chosen. */
export function AddLinkItem({
  courseId,
  unitId,
  position,
  onDone,
  onAdded,
}: {
  courseId: string;
  unitId: string | null;
  position: number | null;
  onDone: () => void;
  /** Added, not canceled. */
  onAdded?: (title: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const add = () => {
    const u = cleanLinkUrl(url);
    if ("error" in u) return setError(u.error);
    if (!title.trim()) return setError("Give the link a title students will understand.");
    start(async () => {
      const r = await newUnitLink(courseId, unitId, position, title, u.url);
      if (r.error) setError(r.error);
      else {
        onAdded?.(title.trim());
        onDone();
      }
    });
  };
  return (
    <div className={formClass} data-testid="add-link">
      <p className="text-sm font-medium text-slate-900">New link</p>
      <LinkFields title={title} url={url} onTitle={setTitle} onUrl={setUrl} onEnter={add} onEscape={onDone} autoFocus />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={add} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
          {pending ? "Adding…" : "Add link"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
        <span className="text-xs text-slate-500">It opens in a new tab, and starts hidden from students.</span>
      </div>
      <Problem text={error} />
    </div>
  );
}

/** "+ Add → File": upload one file, name it, add it hidden at the spot chosen. */
export function AddFileItem({
  courseId,
  unitId,
  position,
  onDone,
  onAdded,
}: {
  courseId: string;
  unitId: string | null;
  position: number | null;
  onDone: () => void;
  /** Added, not canceled. */
  onAdded?: (title: string) => void;
}) {
  const id = useId();
  const { upload, uploading } = useFileUploads();
  const [file, setFile] = useState<{ id: string; name: string; mime: string; bytes: number } | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const busy = uploading.length > 0;

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError(null);
    setFile(null);
    const r = await upload(chosen);
    if ("problem" in r) {
      setError(r.problem);
      return;
    }
    setFile({ id: r.file.id, name: r.file.name, mime: r.file.mime, bytes: r.file.bytes });
    setTitle((t) => t || titleFromFileName(chosen.name));
  };
  const add = () => {
    if (!file) return setError("Choose a file first.");
    if (!title.trim()) return setError("Give the file a title students will understand.");
    start(async () => {
      const r = await newUnitFile(courseId, unitId, position, file.id, title);
      if (r.error) setError(r.error);
      else {
        onAdded?.(title.trim());
        onDone();
      }
    });
  };
  return (
    <div className={formClass} data-testid="add-file">
      <p className="text-sm font-medium text-slate-900">New file</p>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`${id}-file`} className={`${secondaryButtonClass} cursor-pointer`}>
          {file ? "Choose another file" : "Choose a file"}
        </label>
        <input
          id={`${id}-file`}
          type="file"
          className="sr-only"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = "";
          }}
          data-testid="file-input"
        />
        <span className="text-sm text-slate-600" role="status" data-testid="file-chosen">
          {busy
            ? `Uploading ${uploading[0].name}… ${uploading[0].percent}%`
            : file
              ? `${fileKindText(file.mime)} · ${file.name} · ${fileSizeText(file.bytes)} · uploaded`
              : "PDF, Office, picture, sound, video, text or zip, up to 100 MB."}
        </span>
      </div>
      {file && (
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
          Title
          <input
            id={`${id}-title`}
            value={title}
            maxLength={LINK_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
              if (e.key === "Escape") onDone();
              e.stopPropagation();
            }}
            className={`${inputClass} mt-1`}
            data-testid="file-title"
          />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={add} disabled={pending || busy || !file} aria-busy={pending} className={primaryButtonClass}>
          {pending ? "Adding…" : "Add file"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
        <span className="text-xs text-slate-500">It starts hidden from students.</span>
      </div>
      <Problem text={error} />
    </div>
  );
}

/** "Edit link" or "Rename file" from the row's ⋯ menu: changed in place. */
export function EditLinkItem({
  courseId,
  noteId,
  kind,
  title: startTitle,
  url: startUrl,
  onDone,
}: {
  courseId: string;
  noteId: string;
  kind: "link" | "file";
  title: string;
  url: string | null;
  onDone: () => void;
}) {
  const id = useId();
  const [title, setTitle] = useState(startTitle);
  const [url, setUrl] = useState(startUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => {
    if (!title.trim()) return setError("Give it a title.");
    let cleanUrl: string | undefined;
    if (kind === "link") {
      const u = cleanLinkUrl(url);
      if ("error" in u) return setError(u.error);
      cleanUrl = u.url;
    }
    start(async () => {
      const r = await saveUnitLink(courseId, noteId, { title, url: cleanUrl });
      if (r.error) setError(r.error);
      else onDone();
    });
  };
  return (
    <div className="col-span-full space-y-3 rounded-lg bg-slate-50 px-3 py-3" data-testid="edit-link">
      {kind === "link" ? (
        <LinkFields title={title} url={url} onTitle={setTitle} onUrl={setUrl} onEnter={save} onEscape={onDone} autoFocus />
      ) : (
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
          Title
          <input
            id={`${id}-title`}
            autoFocus
            value={title}
            maxLength={LINK_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
              if (e.key === "Escape") onDone();
              e.stopPropagation();
            }}
            className={`${inputClass} mt-1`}
            data-testid="file-title"
          />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
        {kind === "file" && <span className="text-xs text-slate-500">To use a different file, remove this one and add the new file.</span>}
      </div>
      <Problem text={error} />
    </div>
  );
}
