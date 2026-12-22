"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import { heldExport, holdExport } from "@/lib/canvas-course/held-export";
import { exportFiles, readZipFile } from "@/lib/canvas-course/import-pictures";
import { countOf, sizeText, type ImportFile } from "@/lib/canvas-course/report";
import { saveImportFiles } from "@/lib/course-import-actions";

// The review step's files (R5; docs/resources-design.md §6): while the
// teacher looks over the import, the browser takes the files the pages use
// out of their export and stores them as the teacher's own files (R2), so the
// pages show them. Import waits for them.

const SAVE_EVERY = 20;
const AT_ONCE = 3;

export type ImportFiles = { done: boolean; view: React.ReactNode };

export function useImportFiles({
  importId,
  needed,
  bytes,
  saved,
}: {
  importId: string;
  /** The export files the pages being imported use. */
  needed: string[];
  /** Their total size, for the line the teacher sees. */
  bytes: number;
  /** What earlier visits to this review already uploaded. */
  saved: Record<string, ImportFile>;
}): ImportFiles {
  const inputId = useId();
  const { upload } = useFileUploads();
  // undefined: use the export this page was given (the files' or the
  // pictures' step may get it later); null: that export couldn't be read.
  const [chosen, setFile] = useState<Blob | null | undefined>(undefined);
  const file = chosen === undefined ? heldExport(importId) : chosen;
  const [results, setResults] = useState<Record<string, ImportFile>>(saved);
  const [lost, setLost] = useState<string[]>([]);
  const [working, setWorking] = useState(0);
  const [unsaved, setUnsaved] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const known = useRef<Record<string, ImportFile>>(saved);
  const busy = useRef(new Set<string>());
  const toSave = useRef<Record<string, ImportFile>>({});
  const saving = useRef<Promise<void>>(Promise.resolve());


  const flush = useCallback(() => {
    saving.current = saving.current.then(async () => {
      for (;;) {
        const batch = Object.entries(toSave.current).slice(0, 200);
        if (batch.length === 0) return;
        const result = await saveImportFiles(importId, Object.fromEntries(batch));
        if ("error" in result) {
          setProblem(`The files couldn't be saved: ${result.error}`);
          return;
        }
        for (const [f] of batch) delete toSave.current[f];
        setUnsaved(Object.keys(toSave.current).length);
      }
    });
  }, [importId]);

  const settle = useCallback(
    (path: string, result: ImportFile | null) => {
      busy.current.delete(path);
      setWorking((n) => n - 1);
      if (!result) {
        setLost((now) => [...now, path]);
        return;
      }
      known.current = { ...known.current, [path]: result };
      setResults(known.current);
      toSave.current[path] = result;
      setUnsaved(Object.keys(toSave.current).length);
      if (Object.keys(toSave.current).length >= SAVE_EVERY) flush();
    },
    [flush],
  );

  const run = useCallback(
    async (zip: Blob, paths: string[]) => {
      const todo = paths.filter((f) => !(f in known.current) && !busy.current.has(f));
      if (todo.length === 0) return;
      todo.forEach((f) => busy.current.add(f));
      setWorking((n) => n + todo.length);
      setLost((now) => now.filter((f) => !todo.includes(f)));
      let find: Awaited<ReturnType<typeof exportFiles>>;
      try {
        find = await exportFiles(zip);
      } catch {
        todo.forEach((f) => busy.current.delete(f));
        setWorking((n) => Math.max(0, n - todo.length));
        setProblem("Your export couldn't be read. Choose the same Canvas file again.");
        setFile(null);
        return;
      }
      const queue = [...todo];
      const worker = async () => {
        for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
          const entry = find(path);
          if (!entry) {
            settle(path, { problem: "missing" });
            continue;
          }
          try {
            const blob = await readZipFile(zip, entry);
            const name = path.split("/").pop() || "file";
            const r = await upload(new File([blob], name));
            if ("file" in r) settle(path, { id: r.file.id });
            else if (/storage|10 GB/i.test(r.problem)) {
              setProblem(r.problem);
              settle(path, null);
            } else if (/connection|signed out|couldn't record/i.test(r.problem)) settle(path, null);
            // A kind STEMwise doesn't store, or too large: its link keeps its words.
            else settle(path, { problem: "unusable" });
          } catch {
            settle(path, { problem: "unusable" });
          }
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
      flush();
    },
    [upload, settle, flush],
  );

  const neededKey = needed.join("\n");
  useEffect(() => {
    if (file) void run(file, neededKey ? neededKey.split("\n") : []);
  }, [file, neededKey, run]);

  // Leaving now would stop the files.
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
      if (missing.length > 0 && missing.every((f) => !find(f))) {
        setProblem("None of the files are in that export. Choose the same Canvas file you uploaded.");
        return;
      }
    } catch {
      setProblem("That file couldn't be opened. Choose the same Canvas file you uploaded.");
      return;
    }
    holdExport(importId, chosen);
    setFile(chosen);
  }

  if (needed.length === 0) return { done: true, view: null };

  const ready = needed.filter((f) => results[f] && "id" in results[f]).length;
  const unusable = needed.filter((f) => results[f] && "problem" in results[f]).length;
  const settled = needed.every((f) => f in results);
  const done = settled && unsaved === 0 && working === 0;

  const view = (
    <div className="mt-2 space-y-1 text-sm" data-testid="import-files" aria-live="polite">
      <p className="text-slate-700">
        <span className="font-medium" data-testid="import-files-ready">
          Files for pages: {ready.toLocaleString("en-US")} of {needed.length.toLocaleString("en-US")} ready
        </span>{" "}
        <span className="text-slate-500">({sizeText(bytes)} in all)</span>
        {working > 0 && <span className="text-slate-500"> · uploading the rest. Keep this page open.</span>}
      </p>
      {unusable > 0 && (
        <p className="text-slate-600" data-testid="import-files-unusable">
          {countOf(unusable, "file")} couldn&rsquo;t be used (missing, too large or a kind STEMwise doesn&rsquo;t store), so{" "}
          {unusable === 1 ? "its link shows" : "their links show"} only the words.
        </p>
      )}
      {lost.length > 0 && working === 0 && file && (
        <p className="text-red-700" role="alert">
          {countOf(lost.length, "file")} didn&rsquo;t upload. Check your connection, then{" "}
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
          <p>Choose the same Canvas file to finish getting the files. Only the files the pages use are uploaded.</p>
          <label htmlFor={inputId} className={`${secondaryButtonClass} mt-0 inline-flex cursor-pointer`}>
            Choose the file
          </label>
          <input
            id={inputId}
            type="file"
            accept=".imscc,.zip"
            className="sr-only"
            data-testid="import-files-file"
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
  return { done, view };
}
