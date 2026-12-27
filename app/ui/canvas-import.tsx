"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { useImportPictures } from "@/app/ui/course-import-pictures";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import type { ImportPicture } from "@/lib/canvas-course/report";
import { bankPictureFiles, parseCanvasExport, UNUSABLE_PICTURE, type ImportBank, type ImportQuestion } from "@/lib/canvas-qti";
import { importQuestionBatch, type ImportTarget } from "@/lib/import-actions";
import { IMPORT_BATCH_SIZE } from "@/lib/import-limits";
import { gradedSummary } from "@/lib/graded-answers";
import { numberKeySummary } from "@/lib/number-answer";
import { isPlaced, placedKeyText, type PlacedSpec, placedSummary } from "@/lib/placed-answers";
import { classMaterialsPath, skillPath } from "@/lib/paths";
import { plainText, textParts } from "@/lib/question-pictures";
import { KIND_LABEL } from "@/lib/question-types";
import { createClient } from "@/lib/supabase/client";
import { CHOICE_LETTERS } from "@/lib/choice-letters";

type Objective = { id: string; label: string };
type Unit = { id: string; title: string };

type ImportProps = {
  /** The class it imports into. */
  courseId: string;
  /** The signed-in teacher: pictures are uploaded to their folder. */
  teacherId: string;
  className: string;
  /** The class's skills (own and shared). */
  objectives: Objective[];
  units: Unit[];
  /** Where a new skill goes by default: the current unit, or none. */
  defaultUnitId: string | null;
  /** From Import on a skill page: that skill is the destination. */
  defaultObjectiveId: string | null;
};

type Summary = {
  objectiveId: string;
  imported: number;
  duplicates: string[];
  failed: { prompt: string; reason: string }[];
  skipped: number;
  activated: boolean;
};

export function CanvasImport(props: ImportProps) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return <CanvasImportSteps key={generation} {...props} onImportStart={markSubmitted} />;
}

type PictureState = { done: boolean; results: Record<string, ImportPicture> };
const NOTHING_SAVED: Record<string, ImportPicture> = {};
const BUCKET = "question-pictures";

/** A newer question type on one line: its name, its settings and its answer. */
function specLine({ type, settings }: NonNullable<ImportQuestion["spec"]>) {
  if (type === "click") return `${KIND_LABEL[type]}. ${placedSummary(type, settings as PlacedSpec)}.`;
  if (isPlaced(type)) return `${KIND_LABEL[type]}. ${placedKeyText(type, settings as PlacedSpec)}`;
  return `${KIND_LABEL[type]}. ${gradedSummary(type, settings)}. You grade it, so practice leaves it out.`;
}

function CanvasImportSteps({
  courseId,
  teacherId,
  className,
  objectives,
  units,
  defaultUnitId,
  defaultObjectiveId,
  onImportStart,
}: ImportProps & { onImportStart: () => void }) {
  const id = useId();
  const [fileName, setFileName] = useState<string | null>(null);
  const [banks, setBanks] = useState<ImportBank[] | null>(null);
  // The chosen file stays in this tab: its pictures are taken out of it (P2).
  const [zip, setZip] = useState<{ file: File; n: number } | null>(null);
  const [pictures, setPictures] = useState<PictureState>({ done: false, results: {} });
  const [bankIndex, setBankIndex] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);
  const [destination, setDestination] = useState<"new" | "existing">(defaultObjectiveId ? "existing" : "new");
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [unitId, setUnitId] = useState(units.some((u) => u.id === defaultUnitId) ? (defaultUnitId ?? "") : "");
  const [existingId, setExistingId] = useState(defaultObjectiveId ?? objectives[0]?.id ?? "");
  const [activate, setActivate] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [pending, startTransition] = useTransition();
  // A file chosen before the page wakes up would be lost: the box waits.
  const inBrowser = useInBrowser();
  const [dragging, setDragging] = useState(false);
  // dragenter/dragleave fire for every child element; count them so the
  // highlight doesn't flicker while the file moves across the drop zone.
  const dragDepth = useRef(0);

  // A file dropped just outside the drop zone would otherwise make the
  // browser leave the page and open the .zip.
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (pending) return;
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    if (files.length > 1) {
      setBanks(null);
      setFileName(null);
      setParseError("Drop one .zip file at a time.");
      return;
    }
    void onFile(files[0]);
  }

  const chosenBank = banks?.[bankIndex] ?? null;
  const needed = useMemo(() => (chosenBank ? bankPictureFiles(chosenBank.questions) : []), [chosenBank]);
  // A question whose picture couldn't be used stays behind, and says so.
  const bank = useMemo(() => {
    if (!chosenBank) return null;
    const unusable = (q: ImportQuestion) => (q.pictures ?? []).some((p) => "problem" in (pictures.results[p.file] ?? {}));
    const left = chosenBank.questions.filter(unusable);
    if (left.length === 0) return chosenBank;
    return {
      ...chosenBank,
      questions: chosenBank.questions.filter((q) => !unusable(q)),
      skipped: [
        ...chosenBank.skipped,
        ...left.map((q) => ({ sourceId: q.sourceId, preview: plainText(q.prompt).replace(/\s+/g, " ").slice(0, 140), reason: UNUSABLE_PICTURE })),
      ],
    };
  }, [chosenBank, pictures.results]);
  const picturesReady = pictures.done || needed.length === 0;

  async function onFile(file: File | undefined) {
    // Canceling the file picker keeps the current selection.
    if (!file) return;
    setBanks(null);
    setParseError(null);
    setFileName(file.name);
    setZip(null);
    setPictures({ done: false, results: {} });
    try {
      const result = parseCanvasExport(new Uint8Array(await file.arrayBuffer()));
      setBanks(result.banks);
      setZip((before) => ({ file, n: (before?.n ?? 0) + 1 }));
      setBankIndex(0);
      setTitle(result.banks[0].title.slice(0, 200));
    } catch (error) {
      setParseError(error instanceof Error ? error.message : "That file couldn't be read.");
    }
  }

  /** Pictures uploaded for questions that didn't come over (already there, or refused): nothing uses them. */
  function removeUnused() {
    const paths = Object.values(pictures.results).flatMap((r) => ("path" in r ? [r.path] : []));
    // The bucket's rules remove only files no question uses. Best effort: one left behind only takes room.
    if (paths.length) void createClient().storage.from(BUCKET).remove(paths).catch(() => {});
  }

  function runImport() {
    if (!bank || bank.questions.length === 0 || !picturesReady) return;
    if (destination === "new" && !title.trim()) {
      setImportError("Enter a title for the new skill.");
      return;
    }
    if (destination === "existing" && !existingId) {
      setImportError("Choose a skill.");
      return;
    }
    onImportStart();
    setImportError(null);

    startTransition(async () => {
      const items = bank.questions.map((q) => ({
        prompt: q.prompt,
        choices: q.choices,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        ...(q.number ? { number: q.number } : {}),
        ...(q.correctSet ? { correctSet: q.correctSet } : {}),
        ...(q.feedback ? { feedback: q.feedback } : {}),
        ...(q.blanks ? { blanks: q.blanks } : {}),
        ...(q.spec ? { spec: q.spec } : {}),
        ...(q.partPoints === false ? { partPoints: false as const } : {}),
        ...(q.pictures
          ? {
              pictures: q.pictures.map((p) => {
                const ready = pictures.results[p.file] as { path: string; width: number; height: number };
                return { id: p.id, path: ready.path, width: ready.width, height: ready.height, alt: p.alt };
              }),
            }
          : {}),
      }));
      let target: ImportTarget =
        destination === "new"
          ? { kind: "new", title: title.trim(), code: code.trim(), courseId, unitId: unitId || null }
          : { kind: "existing", objectiveId: existingId };
      const total: Summary = {
        objectiveId: "",
        imported: 0,
        duplicates: [],
        failed: [],
        skipped: bank.skipped.length,
        activated: activate,
      };
      setProgress({ done: 0, total: items.length });

      for (let i = 0; i < items.length; i += IMPORT_BATCH_SIZE) {
        const batch = items.slice(i, i + IMPORT_BATCH_SIZE);
        let result;
        try {
          result = await importQuestionBatch(target, activate, batch);
        } catch {
          result = { ok: false as const, error: "The connection was interrupted. Check it, then import the file again." };
        }
        if (!result.ok) {
          setImportError(
            total.imported > 0
              ? `${result.error} ${total.imported} questions were already imported; importing the file again skips those.`
              : result.error,
          );
          if (total.objectiveId) {
            removeUnused();
            setSummary(total);
          }
          setProgress(null);
          return;
        }
        // Later batches go into the skill the first batch created.
        target = { kind: "existing", objectiveId: result.objectiveId };
        total.objectiveId = result.objectiveId;
        total.imported += result.imported;
        total.duplicates.push(...result.duplicates);
        total.failed.push(...result.failed);
        setProgress({ done: Math.min(i + batch.length, items.length), total: items.length });
      }
      setProgress(null);
      removeUnused();
      setSummary(total);
    });
  }

  if (summary) return <ImportSummary courseId={courseId} summary={summary} error={importError} />;

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <h2 className="text-sm font-medium text-slate-700">Canvas export (.zip)</h2>
        <div
          data-testid="drop-zone"
          onDragEnter={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            dragDepth.current += 1;
            setDragging(true);
          }}
          onDragLeave={() => {
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (dragDepth.current === 0) setDragging(false);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }}
          onDrop={onDrop}
          className={`mt-2 flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
            dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-slate-50"
          }`}
        >
          <p className="text-sm text-slate-600">
            {dragging ? (
              <span className="font-medium text-brand-700">Drop the file to read it</span>
            ) : (
              <>
                <span className="font-medium text-slate-800">Drag and drop your Canvas .zip here</span>, or
              </>
            )}
          </p>
          <input
            id={`${id}-file`}
            name="file"
            type="file"
            accept=".zip,application/zip"
            disabled={pending || !inBrowser} aria-busy={pending}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              // Allow choosing the same file again later.
              e.target.value = "";
            }}
            className="peer sr-only"
          />
          <label
            htmlFor={`${id}-file`}
            className={`${secondaryButtonClass} cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600`}
          >
            Choose a file
          </label>
          {fileName && (
            <p className="text-sm text-slate-600" data-testid="file-name">
              Selected: <span className="font-medium text-slate-800">{fileName}</span>
            </p>
          )}
        </div>
        <p className="mt-3 text-sm text-slate-500">
          In Canvas, open a New Quiz that uses your item bank, then choose <strong>Build</strong> →{" "}
          <strong>Exports</strong> → <strong>Create Export</strong> and download the .zip. Upload it here
          without unzipping it. The file is read in your browser; only the questions you import, and their pictures, are sent.
        </p>
        {parseError && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {parseError}
          </p>
        )}
      </Card>

      {bank && (
        <>
          <Card className="p-6">
            {banks!.length > 1 && (
              <div className="mb-4">
                <label htmlFor={`${id}-bank`} className="block text-sm font-medium text-slate-700">
                  This file contains {banks!.length} sets of questions. Import:
                </label>
                <select
                  id={`${id}-bank`}
                  value={bankIndex}
                  onChange={(e) => {
                    const index = Number(e.target.value);
                    setBankIndex(index);
                    setTitle(banks![index].title.slice(0, 200));
                  }}
                  className={inputClass}
                >
                  {banks!.map((b, i) => (
                    <option key={i} value={i}>
                      {b.title} ({b.questions.length} ready)
                    </option>
                  ))}
                </select>
              </div>
            )}
            <h2 className="text-base font-semibold text-slate-900">{bank.title}</h2>
            <p className="mt-1 text-sm text-slate-600" data-testid="import-counts">
              Found {bank.questions.length + bank.skipped.length} questions in {fileName}:{" "}
              <strong>{bank.questions.length} ready to import</strong>
              {bank.skipped.length > 0 && <>, {bank.skipped.length} skipped</>}.
            </p>
            {zip && (
              <QuizPictures key={zip.n} zip={zip.file} teacherId={teacherId} needed={needed} onChange={setPictures} />
            )}

            {bank.skipped.length > 0 && (
              <details className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                <summary className="cursor-pointer font-medium text-amber-900">
                  {bank.skipped.length} questions will be skipped
                </summary>
                <ul className="mt-2 space-y-2 text-amber-900">
                  {bank.skipped.map((s) => (
                    <li key={s.sourceId}>
                      <span className="font-medium">{s.reason}.</span>{" "}
                      <span className="text-amber-800">&ldquo;{s.preview}&rdquo;</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {bank.questions.length > 0 && (
              <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                <summary className="cursor-pointer font-medium text-slate-800">
                  Preview the {bank.questions.length} questions to import
                </summary>
                <ol className="mt-3 space-y-3">
                  {bank.questions.map((q, n) => (
                    <li
                      key={q.sourceId}
                      className="rounded-lg border border-slate-200 bg-white p-4"
                      data-testid="import-preview-question"
                    >
                      <p className="text-xs font-semibold text-slate-500">
                        Question {n + 1}
                      </p>
                      <PreviewText text={q.prompt} pictures={q.pictures} className="mt-1 text-slate-900" />
                      {q.correctSet && (
                        <p className="mt-1 text-xs font-medium text-violet-800" data-testid="import-preview-all-that-apply">
                          All that apply
                        </p>
                      )}
                      {q.blanks && (
                        <div data-testid="import-preview-blanks">
                          <p className="mt-1 text-xs font-medium text-violet-800">Fill in the blanks</p>
                          <ul className="mt-3 space-y-1.5">
                            {q.blanks.map((b, i) => (
                              <li key={i} className="rounded-md border border-accent-300 bg-accent-50 px-3 py-1.5 text-accent-900">
                                <span className="font-semibold">Blank {i + 1}:</span>{" "}
                                {b.kind === "dropdown"
                                  ? `${b.options[b.correct - 1]} (a menu of ${b.options.length})`
                                  : `${b.answers.join(" or ")}${b.rule === "typo" ? " (one typo allowed)" : b.rule === "contains" ? " (contains the word)" : ""}${b.never?.length ? `, never ${b.never.join(" or ")}` : ""}`}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {q.number && (
                        <p
                          className="mt-3 rounded-md border border-accent-300 bg-accent-50 px-3 py-1.5 text-accent-900"
                          data-testid="import-preview-number"
                        >
                          Number answer. {numberKeySummary(q.number)}
                        </p>
                      )}
                      {q.spec && (
                        <p className="mt-3 rounded-md border border-accent-300 bg-accent-50 px-3 py-1.5 text-accent-900" data-testid="import-preview-spec">
                          {specLine(q.spec)}
                        </p>
                      )}
                      <ul className={q.number || q.blanks || q.spec ? "hidden" : "mt-3 space-y-1.5"}>
                        {q.choices.map((c, i) => {
                          const correct = q.correctSet ? q.correctSet.includes(i + 1) : i + 1 === q.correctIndex;
                          return (
                            <li
                              key={i}
                              className={`flex items-start gap-2 rounded-md border px-3 py-1.5 whitespace-pre-wrap ${
                                correct
                                  ? "border-accent-300 bg-accent-50 text-accent-900"
                                  : "border-slate-200 text-slate-700"
                              }`}
                            >
                              <span className="font-semibold">{CHOICE_LETTERS[i]}.</span>
                              <div className="min-w-0 flex-1">
                                <PreviewText text={c} pictures={q.pictures} className="" />
                                {q.feedback?.[i] && (
                                  <p className="mt-0.5 text-slate-600" data-testid="import-preview-choice-feedback">
                                    If they choose this: {q.feedback[i]}
                                  </p>
                                )}
                              </div>
                              {correct && <span className="shrink-0 text-xs font-semibold text-accent-700">Correct</span>}
                            </li>
                          );
                        })}
                      </ul>
                      {q.explanation && (
                        <div className="mt-3 rounded-md bg-slate-50 px-3 py-2" data-testid="import-preview-feedback">
                          <p className="text-xs font-semibold text-slate-500">
                            Feedback shown after answering
                          </p>
                          <PreviewText text={q.explanation} pictures={q.pictures} className="mt-1 text-slate-700" />
                        </div>
                      )}
                      {q.warnings.map((w) => (
                        <p key={w} className="mt-2 text-amber-700">
                          Check after importing: {w}.
                        </p>
                      ))}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </Card>

          {bank.questions.length > 0 && (
            <Card className="space-y-5 p-6">
              <fieldset>
                <legend className="text-sm font-medium text-slate-700">Add the questions to</legend>
                <div className="mt-2 space-y-3">
                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="radio"
                      name="destination"
                      checked={destination === "new"}
                      onChange={() => setDestination("new")}
                      className="mt-0.5 accent-brand-600"
                    />
                    <span className="flex-1">
                      <span className="font-medium text-slate-800">A new skill</span>
                      {destination === "new" && (
                        <span className="mt-2 grid gap-3 sm:grid-cols-[1fr_10rem]">
                          <input
                            aria-label="New skill title"
                            value={title}
                            maxLength={200}
                            onChange={(e) => setTitle(e.target.value)}
                            className={`${inputClass} mt-0`}
                          />
                          <input
                            aria-label="New skill code (optional)"
                            placeholder="Code (optional)"
                            value={code}
                            maxLength={40}
                            onChange={(e) => setCode(e.target.value)}
                            className={`${inputClass} mt-0`}
                          />
                          {units.length > 0 && (
                            <select
                              aria-label="Unit for the new skill"
                              value={unitId}
                              onChange={(e) => setUnitId(e.target.value)}
                              className={`${inputClass} mt-0 sm:col-span-2`}
                            >
                              <option value="">No unit</option>
                              {units.map((u) => (
                                <option key={u.id} value={u.id}>
                                  In {u.title}
                                </option>
                              ))}
                            </select>
                          )}
                        </span>
                      )}
                    </span>
                  </label>
                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="radio"
                      name="destination"
                      checked={destination === "existing"}
                      disabled={objectives.length === 0}
                      onChange={() => setDestination("existing")}
                      className="mt-0.5 accent-brand-600"
                    />
                    <span className="flex-1">
                      <span className={`font-medium ${objectives.length ? "text-slate-800" : "text-slate-400"}`}>
                        A skill already in {className}
                      </span>
                      {destination === "existing" && (
                        <select
                          aria-label="Existing skill"
                          value={existingId}
                          onChange={(e) => setExistingId(e.target.value)}
                          className={inputClass}
                        >
                          {objectives.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </span>
                  </label>
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-medium text-slate-700">Imported questions are</legend>
                <div className="mt-2 flex flex-wrap gap-6 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="status"
                      checked={activate}
                      onChange={() => setActivate(true)}
                      className="accent-brand-600"
                    />
                    Active (students can get them)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="status"
                      checked={!activate}
                      onChange={() => setActivate(false)}
                      className="accent-brand-600"
                    />
                    Drafts (review them first)
                  </label>
                </div>
              </fieldset>

              <p className="text-sm text-slate-500">
                Answer choices will be shuffled for students. Questions already in the skill are skipped,
                so importing the same file twice is safe.
              </p>

              {importError && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {importError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-4">
                <button type="button" onClick={runImport} disabled={pending || !picturesReady} aria-busy={pending} className={primaryButtonClass}>
                  {progress
                    ? `Importing ${progress.done} of ${progress.total}…`
                    : picturesReady
                      ? `Import ${bank.questions.length} questions`
                      : "Getting pictures ready…"}
                </button>
                <Link href={classMaterialsPath(courseId, { kind: "skills" })} className="btn btn-plain">
                  Cancel
                </Link>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The chosen file's pictures: taken out of it, shrunk and uploaded while the
 * teacher looks over the questions (the course import's way, P2). A new file
 * or another set of questions starts afresh.
 */
function QuizPictures({
  zip,
  teacherId,
  needed,
  onChange,
}: {
  zip: Blob;
  teacherId: string;
  needed: string[];
  onChange: (state: PictureState) => void;
}) {
  const { done, results, view } = useImportPictures({ zip, teacherId, needed, saved: NOTHING_SAVED });
  useEffect(() => onChange({ done, results }), [done, results, onChange]);
  return view;
}

const pictureLabel = (alt: string | undefined) => (alt ? `Picture: ${alt}` : "Picture");

/** A question's text in the preview; a picture shows as a box with its description. */
function PreviewText({ text, pictures, className }: { text: string; pictures?: ImportQuestion["pictures"]; className: string }) {
  const parts = textParts(text);
  if (!parts.some((p) => p.kind === "picture")) return <span className={`block whitespace-pre-wrap ${className}`}>{text}</span>;
  return (
    <span className={`block space-y-1 ${className}`}>
      {parts.map((p, i) =>
        p.kind === "text" ? (
          <span key={i} className="block whitespace-pre-wrap">
            {p.text}
          </span>
        ) : (
          <span
            key={i}
            data-testid="import-preview-picture"
            className="block w-fit rounded border border-dashed border-slate-300 bg-slate-50 px-2 py-1 text-xs text-slate-600"
          >
            {pictureLabel(pictures?.find((x) => x.id === p.id)?.alt)}
          </span>
        ),
      )}
    </span>
  );
}

function ImportSummary({ courseId, summary, error }: { courseId: string; summary: Summary; error: string | null }) {
  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center gap-3">
        <h2 className="text-base font-semibold text-slate-900">Import finished</h2>
        {summary.failed.length === 0 && !error ? (
          <StatusBadge tone="accent">Done</StatusBadge>
        ) : (
          <StatusBadge tone="amber">Needs attention</StatusBadge>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <ul className="space-y-1 text-sm text-slate-700">
        <li>
          <strong>{summary.imported}</strong> imported{" "}
          {summary.imported > 0 && (summary.activated ? "as active questions" : "as drafts")}
        </li>
        {summary.duplicates.length > 0 && (
          <li>
            <strong>{summary.duplicates.length}</strong> already in this skill, so not imported again
          </li>
        )}
        {summary.skipped > 0 && (
          <li>
            <strong>{summary.skipped}</strong> skipped (a kind STEMwise doesn&rsquo;t have yet, or one it couldn&rsquo;t read)
          </li>
        )}
      </ul>
      {summary.failed.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p className="font-medium">These couldn&rsquo;t be imported:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {summary.failed.map((f, i) => (
              <li key={i}>
                {f.reason}: &ldquo;{f.prompt}&rdquo;
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {summary.objectiveId && (
          <Link href={skillPath(courseId, summary.objectiveId)} className={primaryButtonClass}>
            Open the skill
          </Link>
        )}
        <Link href={classMaterialsPath(courseId, { kind: "skills" })} className={secondaryButtonClass}>
          Back to the class&rsquo;s skills
        </Link>
      </div>
    </Card>
  );
}
