"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { SaveStatusPill, SaveStatusProvider, SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import { SyllabusBlocks } from "@/app/ui/syllabus-blocks";
import type { FileMap } from "@/lib/rich-render";
import type { Syllabus } from "@/lib/syllabus";
import { saveSyllabus, setSyllabusOptions, type SyllabusOptions } from "@/lib/syllabus-actions";

// The Syllabus tab for the teacher (R4): the text in the Full editor, Show
// to students, and switches for the blocks STEMwise fills in. The blocks
// themselves are drawn by the server below (what students see).

export function SyllabusEditor({
  courseId,
  syllabus,
  files,
  settingsHref,
  printHref,
}: {
  courseId: string;
  syllabus: Syllabus;
  files: FileMap;
  settingsHref: string;
  printHref: string;
}) {
  return (
    <SaveStatusProvider>
      <Inner courseId={courseId} syllabus={syllabus} files={files} settingsHref={settingsHref} printHref={printHref} />
    </SaveStatusProvider>
  );
}

function Inner(props: Parameters<typeof SyllabusEditor>[0]) {
  const { courseId, syllabus } = props;
  const [shown, setShown] = useState(syllabus.visible);
  const [blocks, setBlocks] = useState({ showGrading: syllabus.showGrading, showLate: syllabus.showLate, showUnits: syllabus.showUnits });
  const [visibleError, setVisibleError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const uploads = useFileUploads(props.files);
  const body = useAutosave((h: string) => saveSyllabus(courseId, h), { delay: 1000 });

  const toggle = () => {
    const next = !shown;
    setVisibleError(null);
    start(async () => {
      const res = await setSyllabusOptions(courseId, { visible: next });
      if (res.error) setVisibleError(res.error);
      else setShown(next);
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${shown ? "bg-brand-50 text-brand-800" : "bg-slate-100 text-slate-700"}`}
            data-testid="syllabus-status"
          >
            Syllabus · {shown ? "Visible" : "Draft"}
          </span>
          <SaveStatusPill audience={shown ? "Students see changes right away" : "Only you can see this draft"} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={props.printHref} className={secondaryButtonClass} data-testid="syllabus-preview">
            Preview and print
          </Link>
          <button type="button" className={shown ? secondaryButtonClass : primaryButtonClass} onClick={toggle} disabled={pending} data-testid="syllabus-visible">
            {pending ? (shown ? "Moving to draft…" : "Showing…") : shown ? "Back to draft" : "Show to students"}
          </button>
        </div>
      </div>
      {visibleError && (
        <p className="text-sm text-red-700" role="alert">
          {visibleError}
        </p>
      )}

      <section aria-label="Syllabus text">
        <FullEditor
          level="full"
          label="Syllabus"
          value={syllabus.html}
          onChange={(h) => body.schedule(h)}
          onBlur={() => body.saveNow()}
          placeholder="Welcome, how to reach you, materials, expectations… Grades and the late policy are added below for you."
          testId="syllabus-editor"
          files={uploads}
        />
        <div className="mt-1 min-h-5">
          <SavedCheck state={body.state} error={body.error} />
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white" aria-labelledby="blocks-title" data-testid="syllabus-blocks">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 id="blocks-title" className="font-semibold text-slate-900">
            Filled in by STEMwise
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            These come from your class settings and change when they do, so you never type them twice. They show after your text.{" "}
            <Link href={props.settingsHref} className="font-medium text-brand-700 hover:text-brand-800">
              Class settings
            </Link>
          </p>
        </div>
        <div className="divide-y divide-slate-100 px-5">
          {(
            [
              ["showGrading", "How grades work", "Grade categories and their weights."],
              ["showLate", "Late and missing work", "Your late and missing work policy, in plain words."],
              ["showUnits", "Units", "The list of units, in order."],
            ] as const
          ).map(([field, label, hint]) => (
            <BlockSwitch
              key={field}
              courseId={courseId}
              field={field}
              label={label}
              hint={hint}
              on={blocks[field]}
              onChange={(v) => setBlocks((b) => ({ ...b, [field]: v }))}
            />
          ))}
        </div>
        <div className="space-y-6 border-t border-slate-100 bg-slate-50/60 px-5 py-5">
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">What students see below your text</p>
          <SyllabusBlocks s={{ ...syllabus, ...blocks }} />
          {!blocks.showGrading && !blocks.showLate && !(blocks.showUnits && syllabus.units.length > 0) && (
            <p className="text-sm text-slate-600">Nothing: every block is switched off.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function BlockSwitch({
  courseId,
  field,
  label,
  hint,
  on,
  onChange,
}: {
  courseId: string;
  field: keyof Omit<SyllabusOptions, "visible">;
  label: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const save = useAutosave((v: boolean) => setSyllabusOptions(courseId, { [field]: v }), { delay: 0 });
  return (
    <div className="py-3">
      <label className="flex min-h-11 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-4"
          checked={on}
          onChange={(e) => {
            onChange(e.target.checked);
            save.schedule(e.target.checked);
          }}
          data-testid={`syllabus-${field}`}
        />
        <span>
          <span className="font-medium text-slate-900">{label}</span>
          <span className="block text-sm text-slate-600">{hint}</span>
        </span>
      </label>
      <div className="min-h-5">
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </div>
  );
}
