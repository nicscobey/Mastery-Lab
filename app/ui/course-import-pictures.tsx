"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { heldExport, holdExport } from "@/lib/canvas-course/held-export";
import { exportFiles, preparePictures } from "@/lib/canvas-course/import-pictures";
import { filesOf } from "@/lib/canvas-course/joined-pictures";
import { countOf, type ImportPicture } from "@/lib/canvas-course/report";
import { saveImportPictures } from "@/lib/course-import-actions";
import { shrinkPicture } from "@/lib/picture-shrink";
import { createClient } from "@/lib/supabase/client";

// The review step's pictures (P2): while the teacher looks over the import,
// the browser takes the pictures the questions use out of their export,
// shrinks and uploads them. Import waits for them, and nothing else does.
// The single-quiz import (Skills › Import from Canvas) uses it too, with the
// file it was given and nothing saved between visits.

const BUCKET = "question-pictures";
const SAVE_EVERY = 20;

export type ImportPictures = {
  /** Every needed file is settled and saved: Import can start. */
  done: boolean;
  /** Each file settled so far: uploaded, or why it can't be used. */
  results: Record<string, ImportPicture>;
  view: React.ReactNode;
};

export function useImportPictures({
  importId,
  zip,
  teacherId,
  needed,
  saved,
}: {
  /** The course import whose review this is: what's got ready is saved with it. None: nothing is saved (the single-quiz import). */
  importId?: string;
  /** The export, when the page has it itself (the single-quiz import). */
  zip?: Blob;
  teacherId: string;
  /** The picture files the items being imported use. */
  needed: string[];
  /** What earlier visits to this review already got ready. */
  saved: Record<string, ImportPicture>;
}): ImportPictures {
  const inputId = useId();
  // undefined: use the export this page was given (the files' or the
  // pictures' step may get it later); null: that export couldn't be read.
  const [chosen, setFile] = useState<Blob | null | undefined>(undefined);
  const file = chosen === undefined ? (zip ?? (importId ? heldExport(importId) : null)) : chosen;
  const [results, setResults] = useState<Record<string, ImportPicture>>(saved);
  const [lost, setLost] = useState<string[]>([]);
  const [working, setWorking] = useState(0);
  const [unsaved, setUnsaved] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const known = useRef<Record<string, ImportPicture>>(saved);
  const busy = useRef(new Set<string>());
  const toSave = useRef<Record<string, ImportPicture>>({});
  const saving = useRef<Promise<void>>(Promise.resolve());


  const flush = useCallback(() => {
    saving.current = saving.current.then(async () => {
      if (!importId) return;
      for (;;) {
        const batch = Object.entries(toSave.current).slice(0, 200);
        if (batch.length === 0) return;
        const result = await saveImportPictures(importId, Object.fromEntries(batch));
        if ("error" in result) {
          setProblem(`The pictures couldn't be saved: ${result.error}`);
          return;
        }
        for (const [f] of batch) delete toSave.current[f];
        setUnsaved(Object.keys(toSave.current).length);
      }
    });
  }, [importId]);

  const run = useCallback(
    async (zip: Blob, files: string[]) => {
      const todo = files.filter((f) => !(f in known.current) && !busy.current.has(f));
      if (todo.length === 0) return;
      todo.forEach((f) => busy.current.add(f));
      setWorking((n) => n + todo.length);
      setLost((now) => now.filter((f) => !todo.includes(f)));
      await preparePictures({
        zip,
        files: todo,
        teacherId,
        shrink: shrinkPicture,
        upload: async (path, picture) => {
          const { error } = await createClient().storage.from(BUCKET).upload(path, picture.blob, { contentType: picture.type, upsert: false });
          if (error && /row-level security|unauthorized|policy/i.test(error.message)) {
            setProblem("Your pictures have reached STEMwise's 1 GB limit. Remove pictures from questions you no longer use, then choose Retry.");
          }
          return !error;
        },
        done: (f, result) => {
          busy.current.delete(f);
          setWorking((n) => n - 1);
          if (!result) {
            setLost((now) => [...now, f]);
            return;
          }
          known.current = { ...known.current, [f]: result };
          setResults(known.current);
          if (importId) toSave.current[f] = result;
          setUnsaved(Object.keys(toSave.current).length);
          if (Object.keys(toSave.current).length >= SAVE_EVERY) flush();
        },
      }).catch(() => {
        // The file couldn't be read at all: everything not done is lost for now.
        todo.forEach((f) => busy.current.delete(f));
        setWorking((n) => Math.max(0, n - todo.length));
        setProblem("Your export couldn't be read. Choose the same Canvas file again.");
        setFile(null);
      });
      flush();
    },
    [importId, teacherId, flush],
  );

  const neededKey = needed.join("\n");
  useEffect(() => {
    if (file) void run(file, neededKey ? neededKey.split("\n") : []);
  }, [file, neededKey, run]);

  // Leaving now would stop the pictures.
  useEffect(() => {
    if (working === 0 && unsaved === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working, unsaved]);

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    setProblem(null);
    try {
      const find = await exportFiles(chosen);
      const missing = needed.filter((f) => !(f in known.current));
      if (missing.length > 0 && missing.every((f) => filesOf(f).some((name) => !find(name)))) {
        setProblem("None of the pictures are in that file. Choose the same Canvas file you uploaded.");
        return;
      }
    } catch {
      setProblem("That file couldn't be opened. Choose the same Canvas file you uploaded.");
      return;
    }
    if (importId) holdExport(importId, chosen);
    setFile(chosen);
  }

  if (needed.length === 0) return { done: true, results, view: null };

  const ready = needed.filter((f) => results[f] && "path" in results[f]).length;
  const unusable = needed.filter((f) => results[f] && "problem" in results[f]).length;
  const settled = needed.every((f) => f in results);
  const done = settled && unsaved === 0 && working === 0;

  const view = (
    <div className="mt-2 space-y-1 text-sm" data-testid="import-pictures" aria-live="polite">
      <p className="text-slate-700">
        <span className="font-medium" data-testid="import-pictures-ready">
          Pictures: {ready.toLocaleString("en-US")} of {needed.length.toLocaleString("en-US")} ready
        </span>
        {working > 0 && <span className="text-slate-500"> · getting the rest. Keep this page open.</span>}
      </p>
      {unusable > 0 && (
        <p className="text-slate-600" data-testid="import-pictures-unusable">
          {countOf(unusable, "picture")} couldn&rsquo;t be used, so {unusable === 1 ? "its questions stay" : "their questions stay"} behind.
        </p>
      )}
      {lost.length > 0 && working === 0 && file && (
        <p className="text-red-700" role="alert">
          {countOf(lost.length, "picture")} didn&rsquo;t upload. Check your connection, then{" "}
          <button type="button" className="font-medium underline" onClick={() => void run(file, lost)}>
            Retry
          </button>
          .
        </p>
      )}
      {problem && (
        <p className="text-red-700" role="alert">
          {problem}
          {unsaved > 0 && (
            <>
              {" "}
              <button
                type="button"
                className="font-medium underline"
                onClick={() => {
                  setProblem(null);
                  flush();
                }}
              >
                Retry
              </button>
            </>
          )}
        </p>
      )}
      {!file && !settled && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
          <p>Choose the same Canvas file to finish getting the pictures. It stays on your computer: only the pictures are uploaded.</p>
          <label htmlFor={inputId} className={`${secondaryButtonClass} mt-0 inline-flex cursor-pointer`}>
            Choose the file
          </label>
          <input
            id={inputId}
            type="file"
            accept=".imscc,.zip"
            className="sr-only"
            data-testid="import-pictures-file"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.target.value = "";
              void choose(chosen);
            }}
          />
        </div>
      )}
    </div>
  );
  return { done, results, view };
}
