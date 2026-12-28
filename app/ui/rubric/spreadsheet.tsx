"use client";

import { useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { createRubric } from "@/lib/rubric-actions";
import { fromDraft, plainNumber, draftTop, readSpan, type Rubric } from "@/lib/rubric";
import { blankCsv, readRubricCsv, rubricCsv, type CsvRubric } from "@/lib/rubric-csv";

/** Saves text as a file on the teacher's computer. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const downloadRubric = (r: Rubric) => download(`${r.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Rubric"}.csv`, rubricCsv(r));

/** "Add from a spreadsheet": choose a file, check what was read, fix what's missing, add. */
export function RubricSpreadsheet({ courseId, onClose, onDone }: { courseId: string; onClose: () => void; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; rubrics: CsvRubric[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const ready = !!file && file.rubrics.every((r) => !!fromDraft(r.draft).rubric);
  const count = file?.rubrics.length ?? 0;

  const read = async (f: File) => {
    setError(null);
    if (/\.(xlsx?|numbers)$/i.test(f.name)) return setError("Save the spreadsheet as a CSV file first (File, then Download or Save as, then CSV), and choose that.");
    if (f.size > 1_000_000) return setError("That file is too big to be a rubric.");
    const got = readRubricCsv(await f.text());
    if (got.problem !== undefined) return setError(got.problem);
    setFile({ name: f.name, rubrics: got.rubrics });
  };
  const setPoints = (r: number, row: number, level: number, points: string) =>
    setFile(
      (was) =>
        was && {
          ...was,
          rubrics: was.rubrics.map((x, i) =>
            i === r ? { ...x, draft: { ...x.draft, rows: x.draft.rows.map((y, j) => (j === row ? { ...y, levels: y.levels.map((l, k) => (k === level ? { ...l, points } : l)) } : y)) } } : x,
          ),
        },
    );
  const add = () =>
    start(async () => {
      setError(null);
      for (const [i, r] of file!.rubrics.entries()) {
        const made = fromDraft(r.draft);
        const saved = made.rubric ? await createRubric(courseId, made.rubric, null) : { error: made.problem };
        if (saved.error) {
          // What's added already isn't added twice.
          setFile({ ...file!, rubrics: file!.rubrics.slice(i) });
          return setError(saved.error);
        }
      }
      toast({ message: count === 1 ? "Rubric added." : `${count} rubrics added.` });
      onDone();
    });

  return (
    <PopUp
      title="Add a rubric from a spreadsheet"
      onClose={onClose}
      testId="rubric-spreadsheet"
      strip={
        <>
          <button type="button" className={file ? secondaryButtonClass : primaryButtonClass} onClick={() => input.current?.click()}>
            {file ? "Choose another file" : "Choose a file"}
          </button>
          {file && (
            <button type="button" className={primaryButtonClass} disabled={!ready || pending} onClick={add}>
              {pending ? "Adding…" : count === 1 ? "Add rubric" : `Add ${count} rubrics`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          aria-label="Spreadsheet file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(f);
          }}
        />
        {file ? (
          <p>
            We read <span className="font-semibold">{file.name}</span>. Check it, then add it.
          </p>
        ) : (
          <p>Choose a CSV file with one line for each row of the rubric.</p>
        )}
        {error && (
          <Message kind="bad" role="alert">
            {error}
          </Message>
        )}
        {file?.rubrics.map((r, i) => (
          <div key={r.draft.name}>
            <h3 className="mb-1.5 text-base font-bold text-navy">{r.draft.name}</h3>
            <div className="table-box">
              <table className="site-table w-full text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="px-3 py-2">Row</th>
                    <th scope="col" className="px-3 py-2">Points</th>
                    <th scope="col" className="px-3 py-2">Levels</th>
                  </tr>
                </thead>
                <tbody>
                  {r.draft.rows.map((row, j) => {
                    const gaps = r.gaps.filter((g) => g.row === j);
                    return (
                      <tr key={row.id}>
                        <th scope="row" className="px-3 py-2.5 font-semibold">{row.title}</th>
                        <td className="px-3 py-2.5 tabular-nums">{row.kind === "note" ? "–" : plainNumber(draftTop(row))}</td>
                        <td className="px-3 py-2.5">
                          {row.kind === "note" ? "Comment only" : row.kind === "points" ? "Points only" : gaps.length === 0 && row.levels.map((l) => `${l.name} ${l.points}`.trim()).join(" · ")}
                          {gaps.map((g) => {
                            const name = row.levels[g.level].name || `level ${g.level + 1}`;
                            return (
                              <div key={g.level}>
                                <p className="font-semibold text-red-800">
                                  Line {g.line} has no points for “{name}”.
                                </p>
                                <label className="mt-1 flex items-center gap-2">
                                  {name} is worth
                                  <input
                                    value={row.levels[g.level].points}
                                    onChange={(e) => setPoints(i, j, g.level, e.target.value)}
                                    aria-label={`Points for ${name} in ${row.title}`}
                                    aria-invalid={readSpan(row.levels[g.level].points) ? undefined : true}
                                    inputMode="decimal"
                                    className="box-input w-16 px-2"
                                  />
                                  points
                                </label>
                              </div>
                            );
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!r.gaps.length && fromDraft(r.draft).problem && <p role="alert" className="mt-2 text-sm text-red-700">{fromDraft(r.draft).problem}</p>}
          </div>
        ))}
        <p className="text-slate-700">
          Making your own file?{" "}
          <button type="button" className="font-medium text-brand-700 underline underline-offset-2" onClick={() => download("Blank rubric.csv", blankCsv())}>
            Download a blank one to fill in
          </button>
          . A rubric downloaded from Canvas works too.
        </p>
      </div>
    </PopUp>
  );
}
