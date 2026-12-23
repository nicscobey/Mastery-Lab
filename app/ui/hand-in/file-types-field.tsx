"use client";

import { useId, useState } from "react";
import type { Hold } from "@/app/ui/open-work";
import { SavedCheck, useAutosave, type SaveResult } from "@/app/ui/save-status";
import { FILE_TYPE_LABELS, FILE_TYPE_NOTES, FILE_TYPES, type FileType } from "@/lib/hand-in/settings";

// Which files students can hand in (docs/hand-in-file-types-design.md): on a
// hand-in's Settings, and the class's default for new ones. One type always
// stays ticked.

export function FileTypesField({
  legend = "What students can hand in",
  hint,
  value,
  save: saveValue,
  hold,
  onChange,
  disabled = false,
  tag,
  testId,
}: {
  legend?: string;
  hint: string;
  value: FileType[];
  save: (types: FileType[]) => Promise<SaveResult>;
  /** On work students can open: its change waits for Save changes. */
  hold?: Hold<FileType[]>;
  onChange: (types: FileType[]) => void;
  disabled?: boolean;
  tag?: React.ReactNode;
  testId: string;
}) {
  const id = useId();
  const save = useAutosave(saveValue, { hold });
  const [needsOne, setNeedsOne] = useState(false);
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[15rem_1fr] sm:items-start">
      <div>
        <span id={`${id}-legend`} className="text-sm font-medium text-slate-700">
          {legend}
        </span>
        <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
      </div>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div role="group" aria-labelledby={`${id}-legend`} className="min-w-0 space-y-2.5 text-sm text-slate-800" data-testid={testId}>
          {FILE_TYPES.map((t) => (
            <label key={t} className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={value.includes(t)}
                disabled={disabled}
                aria-describedby={`${id}-${t}`}
                onChange={(e) => {
                  const next = FILE_TYPES.filter((x) => (x === t ? e.target.checked : value.includes(x)));
                  setNeedsOne(next.length === 0);
                  if (next.length === 0) return;
                  onChange(next);
                  save.saveNow(next);
                }}
                className="mt-0.5 size-4 shrink-0 accent-brand-600"
              />
              <span>
                <span className="font-medium">{FILE_TYPE_LABELS[t]}</span>
                <span id={`${id}-${t}`} className="block text-xs text-slate-600">
                  {FILE_TYPE_NOTES[t]}
                </span>
              </span>
            </label>
          ))}
          {needsOne && (
            <p role="alert" className="text-sm text-red-700">
              Keep at least one ticked, so students can hand something in.
            </p>
          )}
        </div>
        {tag}
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </div>
  );
}
