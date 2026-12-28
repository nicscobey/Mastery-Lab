"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";
import { HomePanel, RowList } from "@/app/ui/home/panels";
import { useLetters } from "@/app/ui/observers/letters";
import { StudentFinder } from "@/app/ui/observers/student-finder";
import { makeInvitations } from "@/lib/observers-actions";
import {
  byStudent,
  checkList,
  exampleCsv,
  invitationsCsv,
  isEmail,
  problemText,
  readList,
  RELATIONS,
  untilText,
  type Fix,
  type LineToFix,
  type ListRow,
  type MadeInvitation,
  type OfficeStudent,
  type Relation,
} from "@/lib/observers";
import type { SchoolOffice } from "@/lib/observers-data";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** At a time: the database's limit is 500, and this keeps each step short. */
const BATCH = 200;
/** Lines to fix shown at once. */
const FIX_MOST = 50;

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A whole school's observers from one spreadsheet: checked first, then made (docs/observers-design.md). */
export function ImportObservers({ students, observerEmails, office }: { students: OfficeStudent[]; observerEmails: string[]; office: SchoolOffice }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; rows: ListRow[] } | null>(null);
  const [fixes, setFixes] = useState<ReadonlyMap<number, Fix>>(new Map());
  const [said, setSaid] = useState<ReadonlyMap<number, Relation>>(new Map());
  const [rest, setRest] = useState<Relation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ list: MadeInvitation[]; added: number; done: boolean }>({ list: [], added: 0, done: false });
  const { print, busy: printing, letters } = useLetters(office);
  const emails = useMemo(() => new Set(observerEmails), [observerEmails]);
  const check = useMemo(() => (file ? checkList(file.rows, students, emails, fixes, said, rest) : null), [file, students, emails, fixes, said, rest]);

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!/\.(csv|txt|tsv)$/i.test(f.name)) return setError("Choose a .csv file. In Excel or Google Sheets, save or download the sheet as CSV.");
    if (f.size > 5_000_000) return setError("That file is too big to be a list of observers. Choose the .csv of the list.");
    const read = readList(await f.text());
    if (read.problem !== undefined) return setError(read.problem);
    setFixes(new Map());
    setSaid(new Map());
    setRest(null);
    setMade({ list: [], added: 0, done: false });
    setFile({ name: f.name, rows: read.rows });
  };

  const make = async () => {
    if (!check) return;
    setBusy(true);
    setError(null);
    const rows = [...check.invitations, ...check.existing];
    const list: MadeInvitation[] = [...made.list];
    let added = made.added;
    // What went through stays: trying again starts after it.
    for (let at = list.length + added; at < rows.length; at += BATCH) {
      const r = await makeInvitations(rows.slice(at, at + BATCH)).catch(() => ({ error: "That didn’t go through. Check your connection, then try again.", made: undefined, added: undefined }));
      if (r.error !== undefined) {
        const so = list.length + added;
        setMade({ list, added, done: false });
        setError(so > 0 ? `${r.error} The first ${so} are made; press the button again for the rest.` : r.error);
        setBusy(false);
        return;
      }
      list.push(...r.made);
      added += r.added.length;
    }
    setMade({ list, added, done: true });
    setBusy(false);
  };

  const picker = (
    <input
      ref={input}
      id={`${id}-file`}
      type="file"
      accept=".csv,.tsv,.txt,text/csv"
      className="sr-only"
      aria-label="Choose the list"
      onChange={(e) => {
        void choose(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );
  const problem = error && (
    <p role="alert" className="text-sm font-semibold text-red-800">
      {error}
    </p>
  );

  if (!file || !check) {
    return (
      <section className="panel space-y-3 px-4 py-4 text-sm">
        {picker}
        <p>
          Not sure how it should look?{" "}
          <button type="button" className="font-semibold text-brand-700 underline underline-offset-2" onClick={() => download("observers-example.csv", exampleCsv())}>
            Download an example
          </button>
        </p>
        <button type="button" className="btn btn-main" onClick={() => input.current?.click()}>
          Choose the file
        </button>
        <p className="text-slate-600">Nothing is made or sent yet. You’ll see what the list would do first.</p>
        {problem}
      </section>
    );
  }

  if (made.done) {
    const until = made.list[0]?.expiresAt;
    return (
      <>
        <div className="space-y-4 print:hidden" data-testid="import-ready">
          <HomePanel title={made.list.length === 0 ? "Done" : `${plural(made.list.length, "invitation is", "invitations are")} ready`}>
            {made.list.length > 0 && (
              <RowList>
                <Choice title="Send by email" say="Every name, email and link, to send with the school’s own mailing tool.">
                  <button type="button" className="btn btn-main" onClick={() => download("observer-invitations.csv", invitationsCsv(byStudent(made.list), window.location.origin))}>
                    Download the list
                  </button>
                </Choice>
                <Choice title="Send on paper" say="One page each, in order of the student’s last name.">
                  <button type="button" className="btn btn-plain" disabled={printing} aria-busy={printing} onClick={() => print(byStudent(made.list))}>
                    {printing ? "Getting the letters ready…" : "Print all letters"}
                  </button>
                </Choice>
              </RowList>
            )}
            <div className={`space-y-1 px-4 py-3 text-sm text-slate-600 ${made.list.length > 0 ? "border-t border-itemline" : ""}`}>
              {until && (
                <>
                  <p className="font-semibold text-slate-900">Do this before you leave this page. The links and codes can’t be shown again.</p>
                  <p>They work until {untilText(until)}. The list shows who has joined, so you can remind the rest.</p>
                </>
              )}
              {made.added > 0 && <p>{plural(made.added, "observer already had an account, so their students were", "observers already had accounts, so their students were")} added. Nothing to send them.</p>}
            </div>
          </HomePanel>
          <Link href="/observers" className="btn btn-plain">
            Back to observers
          </Link>
        </div>
        {letters}
      </>
    );
  }

  const total = check.invitations.length;
  const started = made.list.length + made.added > 0;
  const fix = (line: number, f: Fix) => setFixes(new Map(fixes).set(line, f));
  return (
    <div className="space-y-4" data-testid="import-check">
      {picker}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-itemline px-4 py-3 text-sm">
        <p className="min-w-0 wrap-anywhere">
          <strong>{file.name}</strong> <span className="text-slate-600">· {plural(file.rows.length, "line", "lines")}</span>
        </p>
        <button type="button" className="btn btn-small btn-plain" disabled={busy || started} onClick={() => input.current?.click()}>
          Choose another file
        </button>
      </div>
      <HomePanel title="Check before anything is made">
        <RowList testId="import-counts">
          <Count n={total} title={total === 1 ? "new invitation" : "new invitations"} say="An observer of two students gets one invitation." />
          <Count n={check.existing.length} title={check.existing.length === 1 ? "already has an account" : "already have an account"} say="The students are added to their accounts. Nothing to send." />
          <Count n={check.notYet.length} title={check.notYet.length === 1 ? "student hasn’t signed in yet" : "students haven’t signed in yet"} say="Their observers can join now, and see them after the student first joins a class." />
        </RowList>
      </HomePanel>
      <HomePanel title="Lines to fix" note={check.toFix.length > 0 ? `(${check.toFix.length})` : undefined} testId="import-fix">
        {check.toFix.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-600">All lines are ready.</p>
        ) : (
          <RowList>
            {check.toFix.slice(0, FIX_MOST).map((l) => (
              <FixLine key={l.line} l={l} fix={(f) => fix(l.line, f)} say={(r) => setSaid(new Map(said).set(l.line, r))} />
            ))}
          </RowList>
        )}
        {check.toFix.length > FIX_MOST && (
          <p className="border-t border-itemline px-4 py-3 text-sm text-slate-600">
            And {check.toFix.length - FIX_MOST} more. With this many, it’s quicker to fix the spreadsheet and choose it again.
          </p>
        )}
      </HomePanel>
      {(check.unsaid > 0 || rest) && (
        <HomePanel title="Who are they to the students?" testId="import-relation">
          <fieldset className="px-4 py-3 text-sm" disabled={busy || started}>
            <legend className="sr-only">Who are they to the students?</legend>
            <p className="mb-2">{check.unsaid === 0 || check.unsaid === total + check.existing.length ? "The list doesn’t say, so this counts for everyone without an answer." : `${plural(check.unsaid, "observer has", "observers have")} no answer in the list. This counts for them.`} You can change it for one person later.</p>
            <div className="divide-y divide-slate-200 rounded-lg border border-itemline">
              {RELATIONS.map((o) => (
                <label key={o.value} className="flex cursor-pointer items-start gap-3 px-4 py-3">
                  <input type="radio" name={`${id}-relation`} className="mt-0.5 size-5 shrink-0 accent-navy" checked={rest === o.value} onChange={() => setRest(o.value)} />
                  <span>
                    <span className="block font-semibold text-slate-900">{o.name}</span>
                    <span className="block text-slate-600">{o.sees}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </HomePanel>
      )}
      {problem}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-main" disabled={busy || total + check.existing.length === 0 || check.toFix.length > 0 || check.unsaid > 0} aria-busy={busy} onClick={make}>
          {busy ? "Making them…" : total > 0 ? `Make ${plural(total, "invitation", "invitations")}` : "Add the students"}
        </button>
        <p className="text-sm text-slate-600">{check.toFix.length > 0 ? "Fix or skip each line above first." : check.unsaid > 0 ? "Choose who they are first." : "Nothing is sent. You choose how to send them next."}</p>
      </div>
    </div>
  );
}

function Count({ n, title, say }: { n: number; title: string; say: string }) {
  return (
    <li className="flex items-center gap-x-5 px-4 py-3">
      <strong className="w-14 shrink-0 text-right text-xl tabular-nums">{n.toLocaleString("en-US")}</strong>
      <div className="min-w-0">
        <p className="font-semibold text-slate-900">{title}</p>
        <p className="text-slate-600">{say}</p>
      </div>
    </li>
  );
}

function Choice({ title, say, children }: { title: string; say: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-72">
        <p className="font-semibold text-slate-900">{title}</p>
        <p className="text-slate-600">{say}</p>
      </div>
      {children}
    </li>
  );
}

function FixLine({ l, fix, say }: { l: LineToFix; fix: (f: Fix) => void; say: (r: Relation) => void }) {
  const [choosing, setChoosing] = useState(false);
  // What's wrong with the observer's name or email is fixed in the spreadsheet.
  const aboutStudent = l.problem === "no_student" || l.problem === "bad_student_email" || l.problem === "no_student_email";
  return (
    <li className="px-4 py-3" data-testid="line-to-fix">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          <p className="font-semibold wrap-anywhere">
            Line {l.line}: {problemText(l)}
          </p>
          <p className="text-slate-600 wrap-anywhere">Observer: {l.name || l.email || "not in the list"}</p>
        </div>
        {l.problem === "bad_relation" &&
          RELATIONS.map((r) => (
            <button key={r.value} type="button" className="btn btn-small btn-plain" aria-label={`Line ${l.line}: ${r.name}`} onClick={() => say(r.value)}>
              {r.name}
            </button>
          ))}
        {aboutStudent && l.closest && (
          <button type="button" className="btn btn-small btn-plain" onClick={() => fix({ student: l.closest! })}>
            Use {l.closest.name}
          </button>
        )}
        {l.problem === "no_student" && isEmail(l.studentEmail) && (
          <button type="button" className="btn btn-small btn-plain" onClick={() => fix("waiting")} aria-label={`Line ${l.line}: keep, they haven’t signed in yet`}>
            Not signed in yet
          </button>
        )}
        {aboutStudent && (
          <button type="button" className="btn btn-small btn-plain" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            Choose a student
          </button>
        )}
        <button type="button" className="btn btn-small btn-plain" aria-label={`Skip line ${l.line}`} onClick={() => fix("skip")}>
          Skip
        </button>
      </div>
      {choosing && (
        <div className="mt-2 max-w-md">
          <StudentFinder id={`line-${l.line}`} label={`Student for line ${l.line}`} autoFocus without={[]} onPick={(student) => fix({ student })} />
        </div>
      )}
    </li>
  );
}
