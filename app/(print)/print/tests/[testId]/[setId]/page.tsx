import { PlacedKey } from "@/app/ui/placed-key";
import { PrintedPlaced } from "@/app/ui/printed-placed";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment, Suspense } from "react";
import { PassageView } from "@/app/ui/passage-view";
import { PrintNow } from "@/app/ui/print-now";
import { QuestionText } from "@/app/ui/question-text";
import { hasPictures, plainText } from "@/lib/question-pictures";
import { SHEET_VIEWS } from "@/app/ui/reference-sheets/sheets";
import { RichContent } from "@/app/ui/rich-content";
import { OverPage } from "@/app/ui/over-page";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { answerLetters, copyVersions, keyVersions, letter, pointsLabel, summaryGrid, totalPoints, type PrintedQuestion } from "@/lib/print";
import { SELECT_ALL } from "@/lib/choices-answer";
import { printedBlanks } from "@/lib/blanks-answer";
import { getPrintSet, type PrintSet } from "@/lib/print-data";
import { SHEETS } from "@/lib/reference-sheets/registry";

export const metadata: Metadata = {
  title: "Print",
};

// A saved print set, ready to print or save as PDF from the browser
// (docs/one-page-builder-design.md §11): ?part=copies is the student copies,
// ?part=keys the answer keys (and the summary grid), so keys never end up in
// the student stack. Each copy starts on a new page; its title and version
// repeat at the top of every page it runs onto.
export default function PrintPage({ params, searchParams }: PageProps<"/print/tests/[testId]/[setId]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-slate-500">Getting the pages ready…</p>}>
      {Promise.all([params, searchParams]).then(([{ testId, setId }, query]) => (
        <PrintSetPages testId={testId} setId={setId} part={query.part === "keys" ? "keys" : "copies"} />
      ))}
    </Suspense>
  );
}

async function PrintSetPages({ testId, setId, part }: { testId: string; setId: string; part: "copies" | "keys" }) {
  await requireTeacher();
  if (!isUuid(testId) || !isUuid(setId)) notFound();
  const set = await getPrintSet(testId, setId);
  if (!set) notFound();
  const copies = part === "copies" ? copyVersions(set.mode, set.count) : [];
  const keys = part === "keys" ? keyVersions(set.mode, set.versions.length, set.options.keys) : [];
  const pages = part === "copies" ? `${copies.length} ${copies.length === 1 ? "copy" : "copies"}` : `${keys.length} ${keys.length === 1 ? "key" : "keys"}`;

  return (
    <>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-6 py-3 print:hidden">
        <p className="min-w-0 flex-1 text-sm text-slate-700">
          <span className="font-semibold text-slate-900">{set.title}</span>: {part === "copies" ? "student copies" : "answer keys"} · {pages}
        </p>
        <Link href={`?part=${part === "copies" ? "keys" : "copies"}`} className="text-sm font-medium text-brand-700 hover:text-brand-800">
          {part === "copies" ? "Answer keys" : "Student copies"}
        </Link>
        <PrintNow label="Print or save as PDF" />
        <OverPage />
      </div>
      <main className="mx-auto max-w-[8.5in] px-6 py-8 text-black print:max-w-none print:p-0" data-testid={`print-${part}`}>
        {part === "copies"
          ? copies.map((v, i) => <Copy key={i} set={set} version={v} />)
          : (
              <>
                {keys.map((v) => (
                  <Key key={v} set={set} version={v} />
                ))}
                {set.mode === "versions" && set.options.summary && <SummaryGrid set={set} />}
              </>
            )}
      </main>
    </>
  );
}

const pageBreak = "break-after-page [&:last-child]:break-after-auto";

/** "Unit 3 quiz · Version 7", repeated at the top of every page of a copy (a table header repeats when printed). */
function RepeatingHeader({ set, version, extra }: { set: PrintSet; version: number; extra?: string }) {
  return (
    <thead>
      <tr>
        <th className="pb-3 text-left text-xs font-normal text-slate-600">
          <span className="flex justify-between gap-4">
            <span>{set.title}</span>
            <span data-testid="print-version">
              {extra ? `${extra} · ` : ""}
              {set.mode === "versions" ? `Version ${version}` : ""}
            </span>
          </span>
        </th>
      </tr>
    </thead>
  );
}

function Copy({ set, version }: { set: PrintSet; version: number }) {
  const questions = set.versions.find((v) => v.number === version)?.questions ?? [];
  const o = set.options;
  return (
    <section className={`mb-12 print:mb-0 ${pageBreak}`} data-testid="print-copy" data-version={version}>
      <table className="w-full">
        <RepeatingHeader set={set} version={version} />
        <tbody>
          <tr>
            <td>
              <h1 className="text-xl font-semibold">{set.title}</h1>
              {o.name_lines && (
                <div className="mt-4 grid grid-cols-[2fr_1fr_1fr] gap-6 text-sm" data-testid="print-name-lines">
                  {["Name", "Period", "Date"].map((l) => (
                    <div key={l} className="flex items-end gap-2">
                      <span>{l}</span>
                      <span className="h-px flex-1 border-b border-black" />
                    </div>
                  ))}
                </div>
              )}
              {o.instructions && set.instructionsHtml && <RichContent html={set.instructionsHtml} files={set.instructionsFiles} print className="mt-4" />}
              {o.points && <p className="mt-3 text-sm">Total: {pointsLabel(totalPoints(questions))}</p>}
              <ol className="mt-6 space-y-6">
                {questions.map((q, i) => (
                  <Fragment key={q.questionId}>
                    {q.passage && q.passage.id !== questions[i - 1]?.passage?.id && (
                      <li className="list-none" data-testid="print-passage">
                        <PassageView html={q.passage.html} print />
                      </li>
                    )}
                    <Question q={q} n={i + 1} points={o.points} workSpace={o.work_space} />
                  </Fragment>
                ))}
              </ol>
            </td>
          </tr>
        </tbody>
      </table>
      {o.sheets &&
        set.sheets.map((id) => {
          const { Sheet } = SHEET_VIEWS[id];
          return (
            <div key={id} className="mt-10 break-before-page break-inside-avoid" data-testid="print-sheet">
              <p className="mb-2 text-xs text-slate-600">
                {SHEETS.find((s) => s.id === id)!.title}
                {set.mode === "versions" ? ` · Version ${version}` : ""}
              </p>
              {/* Each sheet is an SVG with a viewBox: it scales to the page's width. */}
              <div className="w-full [&>svg]:h-auto [&>svg]:w-full">
                <Sheet />
              </div>
            </div>
          );
        })}
    </section>
  );
}

function Question({ q, n, points, workSpace }: { q: PrintedQuestion; n: number; points: boolean; workSpace: boolean }) {
  return (
    <li className="break-inside-avoid" data-testid="print-question">
      {!hasPictures(q.prompt) ? (
        <p className="text-sm whitespace-pre-wrap">
          <span className="font-semibold">{n}.</span> {q.blanks ? printedBlanks(q.prompt, q.blanks.options) : q.prompt}
          {points && <span className="text-slate-600"> ({pointsLabel(q.points)})</span>}
        </p>
      ) : (
      <div className="flex gap-1 text-sm">
        <span className="font-semibold">{n}.</span>
        <div className="min-w-0 flex-1">
          <QuestionText text={q.prompt} html={q.promptHtml} pictures={q.pictures} print className="whitespace-pre-wrap" />
          {points && <p className="text-slate-600">({pointsLabel(q.points)})</p>}
        </div>
      </div>
      )}
      {q.blanks && q.blanks.bank.length > 0 && (
        <p className="mt-2" data-testid="print-word-bank">
          <span className="font-semibold">Word bank:</span> {q.blanks.bank.join(", ")}
        </p>
      )}
      {q.placed ? (
        <PrintedPlaced type={q.placed.type} ask={q.placed.ask} pictures={q.pictures ?? {}} />
      ) : q.graded ? (
        q.graded.type === "written" ? (
          // Lines to write on: about 10 words each, at least 5.
          <div className="mt-3 pl-6" aria-hidden data-testid="print-writing-lines">
            {Array.from({ length: Math.min(25, Math.max(5, Math.ceil((q.graded.minWords ?? 0) / 10) + 2)) }, (_, i) => (
              <div key={i} className="h-8 border-b border-slate-500" />
            ))}
          </div>
        ) : (
          <div className="mt-3 ml-6 h-48 rounded border border-slate-500" aria-hidden data-testid="print-drawing-space" />
        )
      ) : q.blanks ? null : q.number ? (
        <p className="mt-3 pl-6 text-sm" data-testid="print-number-line">
          Answer: <span className="inline-block w-40 border-b border-slate-500" aria-hidden />
          {q.number.asksUnit && (
            <>
              {" "}Units: <span className="inline-block w-16 border-b border-slate-500" aria-hidden />
            </>
          )}
        </p>
      ) : (
      <>
      {q.rightSet && (
        <p className="mt-1 pl-6 text-xs italic" data-testid="print-select-all">
          {SELECT_ALL}
        </p>
      )}
      <ol className="mt-2 space-y-1 pl-6 text-sm">
        {q.choices.map((c, j) => (
          <li key={c.id} className="flex gap-1">
            {q.rightSet && <span className="mt-0.5 inline-block size-3.5 shrink-0 border border-black" aria-hidden data-testid="print-box" />}
            <span>{letter(j)}.</span>
            <QuestionText text={c.body} html={c.body_html} pictures={q.pictures} print as="span" className="whitespace-pre-wrap" label="Picture in this choice" />
          </li>
        ))}
      </ol>
      </>
      )}
      {workSpace && !q.graded && !q.placed && <div className="mt-2 h-24 rounded border border-dashed border-slate-400" aria-hidden />}
    </li>
  );
}

function Key({ set, version }: { set: PrintSet; version: number }) {
  const questions = set.versions.find((v) => v.number === version)?.questions ?? [];
  return (
    <section className={`mb-12 print:mb-0 ${pageBreak}`} data-testid="print-key" data-version={version}>
      <table className="w-full">
        <RepeatingHeader set={set} version={version} extra="Answer key" />
        <tbody>
          <tr>
            <td>
              <h1 className="text-xl font-semibold">
                Answer key{set.mode === "versions" ? `: version ${version}` : ""}
              </h1>
              <p className="mt-1 text-sm">Total: {pointsLabel(totalPoints(questions))}</p>
              <ol className="mt-4 space-y-3 text-sm">
                {questions.map((q, i) => (
                  <li key={q.questionId} className="break-inside-avoid" data-testid="print-key-answer">
                    <span className="font-semibold">
                      {i + 1}. {answerLetters([q])[0]}
                    </span>
                    {q.number && <span className="block text-xs text-slate-700">{q.number.full}</span>}
                    {q.blanks?.key.map((line) => (
                      <span key={line} className="block text-xs text-slate-700" data-testid="print-blank-key">
                        {line}
                      </span>
                    ))}
                    {q.graded?.looking && <span className="block text-xs whitespace-pre-wrap text-slate-700">Looking for: {q.graded.looking}</span>}
                    {q.placed && <PlacedKey type={q.placed.type} spec={q.placed.spec} pictures={q.pictures ?? {}} />}
                    {q.rightSet && <span> (all that apply)</span>}
                    {!q.graded && !q.placed && !q.number && !q.blanks && !q.rightSet && q.correct !== null && <span>: {q.choices[q.correct].body}</span>}
                    <span className="text-slate-600"> ({pointsLabel(q.points)})</span>
                    <p className="text-xs text-slate-600">{shortText(plainText(q.prompt), 120)}</p>
                    {q.explanation && <p className="text-xs text-slate-600">Why: {shortText(plainText(q.explanation), 240)}</p>}
                  </li>
                ))}
              </ol>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function SummaryGrid({ set }: { set: PrintSet }) {
  const grid = summaryGrid(set.versions);
  return (
    <section className="break-before-page" data-testid="print-summary">
      <h1 className="text-xl font-semibold">{set.title}: every version&rsquo;s answers</h1>
      <table className="mt-4 w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className="border border-slate-400 px-1 py-0.5 text-left">Version</th>
            {Array.from({ length: grid.columns }, (_, i) => (
              <th key={i} className="border border-slate-400 px-1 py-0.5">
                {i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((r) => (
            <tr key={r.version}>
              <th className="border border-slate-400 px-1 py-0.5 text-left">{r.version}</th>
              {Array.from({ length: grid.columns }, (_, i) => (
                <td key={i} className="border border-slate-400 px-1 py-0.5 text-center">
                  {r.answers[i] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const shortText = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t);
