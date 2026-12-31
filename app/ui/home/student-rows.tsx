"use client";

import Link from "next/link";
import { FullScreenNote, StartIfAble } from "@/app/ui/full-screen-need";
import { DismissButton } from "@/app/ui/home/dismiss";
import { rowLink } from "@/app/ui/home/panels";
import { KindIcon } from "@/app/ui/kind-tag";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { SubmitWord } from "@/app/ui/submit-by";
import { hidePastDue, showOnHome } from "@/lib/student-home-actions";
import type { HomeItem, HomeTestItem } from "@/lib/student-home-data";
import { classColorHex, dayTimeText, lengthText, studyLabel, testSkillsText, type WorkRow } from "@/lib/student-home";
import { shownKind } from "@/lib/lessons/kind";

// The rows of a student's work on Home and on "All my work".

export function ClassDot({ color }: { color: string }) {
  return <span aria-hidden="true" className="mr-1.5 inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: classColorHex(color) }} />;
}

export type StudentWorkRow = WorkRow<HomeItem, HomeTestItem>;

/** `today`: under a day's own heading only the time is said. */
export function WorkRows({ rows, now, testId }: { rows: StudentWorkRow[]; now: Date; testId?: string }) {
  return (
    <ul className="divide-y divide-slate-200 text-sm" data-testid={testId}>
      {rows.map((r) => (r.type === "work" ? <HomeworkRow key={r.key} h={r.work} now={now} /> : <TestRow key={r.key} t={r.test} now={now} />))}
    </ul>
  );
}

/** The name, how it's submitted, and the button. On a phone the button goes under them. */
const columns = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 sm:grid-cols-[minmax(0,1fr)_8rem_12.5rem]";
const frame = `${columns} items-center gap-y-2 px-4 py-3`;
const submitCell = "max-w-24 text-right text-slate-900 sm:max-w-none sm:text-left";
const buttons = "flex gap-2 max-sm:col-span-2 max-sm:ml-8 sm:flex-wrap sm:justify-end";

/** A list's heading, with the column's: "Today … Submit". Each row says it itself to a screen reader. */
export function WorkHead({ children }: { children?: React.ReactNode }) {
  return (
    <span className={`${columns} items-baseline`}>
      <span className="min-w-0">{children}</span>
      <span aria-hidden="true">Submit</span>
    </span>
  );
}

export function HomeworkRow({ h, now, past = false, done = false }: { h: HomeItem; now: Date; past?: boolean; done?: boolean }) {
  const due = h.dueAt ? when(h.dueAt, now) : null;
  return (
    <li className={frame} data-testid="student-assignment" data-kind={h.kind}>
      <div className="flex min-w-0 gap-3">
        <span className="pt-0.5 text-navy">
          <KindIcon kind={shownKind(h)} />
        </span>
        <div className="min-w-0">
          <Link href={h.page} className={rowLink}>
            {h.title}
          </Link>
          <p className="mt-0.5 text-slate-600">
            <ClassDot color={h.color} />
            {h.className}
            {past && !h.unchecked && (
              <>
                {" "}
                · <strong className="text-red-800">Missing</strong>
              </>
            )}
            {due ? ` · ${past ? "was due" : "due"} ${due}` : " · no due date"}
            {h.graded && " · Graded"} · {done ? h.result : lowerFirst(h.progress)}
          </p>
          {!done && <FullScreenNote required={h.fullScreen} className="mt-0.5" />}
          <LinkedResourceLine kind={h.kind} resources={h.resources} className="mt-0.5 text-sm text-slate-600" />
        </div>
      </div>
      <SubmitWord by={h.submitBy} className={submitCell} />
      {!done && (
        <div className={buttons}>
          <StartIfAble required={h.fullScreen}>
            <Link href={h.action.href} className="btn btn-plain" aria-label={`${h.action.label}: ${h.title}`}>
              {h.action.label}
            </Link>
          </StartIfAble>
          {past &&
            (h.hidden ? (
              <DismissButton label="Put back" name={h.title} small={false} action={() => showOnHome(h.kind, h.id).then(keep(h))} undo={() => hidePastDue([h])} message={`${h.title} is back on Home.`} />
            ) : (
              <DismissButton name={h.title} small={false} action={() => hidePastDue([{ kind: h.kind, id: h.id }]).then(keep(h))} undo={() => showOnHome(h.kind, h.id)} message={h.unchecked ? "Dismissed." : "Dismissed. Your teacher still sees it as missing."} />
            ))}
        </div>
      )}
    </li>
  );
}

const keep = (h: HomeItem) => (r: { error?: string }) => (r.error !== undefined ? { error: r.error } : { id: h.id });
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** A quiz or test that hasn't opened. */
function TestRow({ t, now }: { t: HomeTestItem; now: Date }) {
  const skills = testSkillsText(t.skillsProficient, t.skillsTotal);
  return (
    <li className={frame} data-testid="home-test" data-test-id={t.id}>
      <div className="flex min-w-0 gap-3">
        <span className="pt-0.5 text-navy">
          <KindIcon kind="test" />
        </span>
        <div className="min-w-0">
          <Link href={t.href} className={rowLink}>
            {t.title}
          </Link>
          <p className="mt-0.5 text-slate-600">
            <ClassDot color={t.color} />
            {t.className} · <strong className="text-slate-900">{t.kind === "quiz" ? "Quiz" : "Test"}</strong>{attemptText(t)} · opens {when(t.opensAt, now)} · {lengthText(t.minutes)}
          </p>
          {skills && (
            <p className="mt-0.5 text-slate-600" data-testid="home-test-skills">
              {skills}
            </p>
          )}
          <LinkedResourceLine kind="test" resources={t.resources} className="mt-0.5 text-sm text-slate-600" />
        </div>
      </div>
      <SubmitWord by={t.submitBy} className={submitCell} />
      {t.skillsTotal > 0 && (
        <div className={buttons}>
          <Link href={t.studyHref} className="btn btn-plain" aria-label={`${studyLabel(t.skillsProficient, t.skillsTotal)}: ${t.title}`}>
            {studyLabel(t.skillsProficient, t.skillsTotal)}
          </Link>
        </div>
      )}
    </li>
  );
}

/** Quizzes and tests open now, with their Start button. */
export function OpenTestRows({ tests, now }: { tests: HomeTestItem[]; now: Date }) {
  return (
    <ul className="divide-y divide-slate-200 text-sm">
      {tests.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3" data-testid="home-test" data-test-id={t.id}>
          <span className="self-start pt-0.5 text-navy">
            <KindIcon kind="test" />
          </span>
          <div className="min-w-0 flex-1 basis-52">
            <Link href={t.href} className="text-base font-semibold text-slate-900 hover:underline">
              {t.title}
            </Link>
            <p className="mt-0.5 text-slate-600">
              {t.className}
              {attemptText(t)} · {t.minutes} minutes · {t.closesAt ? `closes ${closes(t.closesAt, now)}` : "open now"}
              {t.status === "in_progress" && (
                <>
                  {" "}
                  · <strong className="text-slate-900">in progress</strong>
                </>
              )}
            </p>
            <LinkedResourceLine kind="test" resources={t.resources} className="mt-0.5 text-sm text-slate-600" />
          </div>
          <SubmitWord by={t.submitBy} whole className="text-slate-900 max-sm:w-full" />
          <Link href={t.href} className="btn btn-main max-sm:w-full" aria-label={`${t.status === "in_progress" ? "Resume" : "Start"}: ${t.title}`}>
            {t.status === "in_progress" ? "Resume" : "Start"}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** " · attempt 2": their teacher gave them another. */
const attemptText = (t: HomeTestItem) => (t.attempt ? ` · attempt ${t.attempt}` : "");

/** The day and time inside a sentence: "due tomorrow, 8:00 AM". */
const when = (iso: string, now: Date) => dayTimeText(iso, now).replace(/^(Today|Tomorrow|Yesterday)/, (d) => d.toLowerCase());

const closes = (iso: string, now: Date) => {
  const text = when(iso, now);
  return text.startsWith("today, ") ? `at ${text.slice(7)}` : text;
};
