"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import type { FileMap } from "@/lib/rich-render";
import { settingText } from "@/lib/score-so-far";
import { useEffect, useId, useRef, useState } from "react";
import { useCarefulSave } from "@/app/ui/careful-save";
import { useLiveSettings, useSetTabStatus } from "@/app/ui/assessment-shell";
import { Card } from "@/app/ui/card";
import { CodeLockControl } from "@/app/ui/code-lock-control";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { FullEditor } from "@/app/ui/editor/full-editor-later";
import { holdFor, onOff, plainSpec, settingSpec, useHold, useOpenWork, useSettled, type FieldSpec, type Hold } from "@/app/ui/open-work";
import { PointsBackField } from "@/app/ui/points-back";
import { SavedCheck, useAutosave, type SaveResult } from "@/app/ui/save-status";
import { useToast } from "@/app/ui/toast";
import { daysText, shareText } from "@/lib/after-score";
import {
  copySettingsToPeriods,
  resetToDefaults,
  saveAccessCode,
  saveAssessmentCategory,
  saveAssessmentSettings,
  saveAttemptCounts,
  saveAttempts,
} from "@/lib/assessment-actions";
import {
  accessCodeProblem,
  alsoChangeText,
  CALCULATOR_CHOICES,
  cleanAccessCode,
  defaultsBarText,
  differentFromDefaults,
  newAccessCode,
  SETTING_DB_KEYS,
  settingsSummary,
  type ItemSettings,
  type PeriodSettings,
  type SettingKey,
} from "@/lib/assessment-page";
import type { AssessmentSettings } from "@/lib/assessment-data";
import {
  ATTEMPT_COUNTS_LABELS,
  ATTEMPT_WAIT_LABELS,
  attemptsChoices,
  attemptsKey,
  fromAttemptsKey,
  RESULTS_RELEASE_LABELS,
  type AttemptCounts,
  type AttemptWait,
} from "@/lib/gradebook";
import { PAPER_MINUTES, questionsText, toPaperMinutes } from "@/lib/answer-files";
import { textChange, wordsOf } from "@/lib/open-work";
import { classSettingsPath } from "@/lib/paths";

// The Settings tab (docs/one-page-builder-design.md §4.2): four cards, every
// field saved as it changes (the header pill and a "✓ Saved" by the field),
// a "not the default" tag on settings that differ from the class's course
// defaults, and Reset to defaults. Settings each period copies when assigned
// (sheets, calculator, scores, answers) offer to update periods that haven't
// opened (§4.3).

type Sheet = { id: string; title: string };
/** An assigned period that hasn't opened, with its own copy of the settings. */
export type UnopenedPeriod = PeriodSettings & { id: string; label: string };

export function AssessmentSettingsTab({
  courseId,
  testId,
  semesterRow,
  initial,
  graded,
  paper,
  defaults,
  backEarners,
  categories,
  sheets,
  unopened,
  started,
  archived,
}: {
  courseId: string;
  testId: string;
  /** "Counts in", when the class has semesters. */
  semesterRow: React.ReactNode;
  initial: AssessmentSettings;
  /** Questions the teacher grades, and the rest. */
  graded: { hand: number; other: number };
  /** It has questions answered on paper: how the pages come in. */
  paper: { numbers: number[]; minutes: number | null } | null;
  defaults: ItemSettings;
  /** Students whose grade has points earned back by practicing: changing that changes their grades. */
  backEarners: number;
  categories: { id: string; name: string; weight: number }[];
  sheets: Sheet[];
  unopened: UnopenedPeriod[];
  /** A student has started: how the paper is built is fixed. */
  started: boolean;
  archived: boolean;
}) {
  const soFar = settingText(graded.hand, graded.other);
  const work = useOpenWork();
  const hold = settingHolds(work, initial, sheets, categories);
  useSettled(Object.values(hold));
  const [values, setValues] = useState<ItemSettings>(() => ({
    timeLimitMinutes: hold.timeLimitMinutes.start,
    shuffleQuestions: hold.shuffleQuestions.start,
    shuffleChoices: hold.shuffleChoices.start,
    oneAtATime: hold.oneAtATime.start,
    allowBack: hold.allowBack.start,
    lockOnLeave: hold.lockOnLeave.start,
    calculator: hold.calculator.start,
    sheets: hold.sheets.start,
    release: hold.release.start,
    showAnswers: hold.showAnswers.start,
    practiceMissed: hold.practiceMissed.start,
    pointsBack: hold.pointsBack.start,
    pointsBackDays: hold.pointsBackDays.start,
    codeLockAfter: hold.codeLockAfter.start,
    attemptCounts: hold.attemptCounts.start,
    attemptsAllowed: hold.attempts.start.allowed,
    attemptWait: hold.attempts.start.wait,
    categoryId: hold.categoryId.start,
  }));
  // Held changes reach the periods that haven't opened only once they're saved: the offer waits for that too.
  const [offer, setOfferHere] = useState<UnopenedPeriod[]>(() => (work?.remembered.offer as UnopenedPeriod[] | undefined) ?? []);
  const setOffer = (next: UnopenedPeriod[]) => {
    setOfferHere(next);
    work?.remember("offer", () => next);
  };
  const attemptsShown: Attempts = { allowed: values.attemptsAllowed, wait: values.attemptWait };
  const heldAttempts = (of: (v: string) => Attempts): Hold<string> => ({ ...hold.attempts, start: "", base: "", put: (v) => hold.attempts.put(of(v), attemptsShown), saved: (v) => hold.attempts.saved(of(v)) });
  const different = new Set(differentFromDefaults(values, defaults));

  // A copied setting changed: offer the periods that haven't opened and now differ.
  const changed = (next: ItemSettings) => {
    setValues(next);
    const item: PeriodSettings = { sheets: next.sheets, calculator: next.calculator, release: next.release, showAnswers: next.showAnswers };
    setOffer(
      unopened.filter(
        (p) =>
          p.calculator !== item.calculator ||
          p.release !== item.release ||
          p.showAnswers !== item.showAnswers ||
          [...p.sheets].sort().join() !== [...item.sheets].sort().join(),
      ),
    );
  };
  const setStatus = useSetTabStatus();
  const { setLive } = useLiveSettings();
  const set = <K extends SettingKey>(key: K, value: ItemSettings[K], copied = false) => {
    const next = { ...values, [key]: value };
    setLive({
      timeLimit: next.timeLimitMinutes,
      item: { sheets: next.sheets, calculator: next.calculator, release: next.release, showAnswers: next.showAnswers },
    });
    if (key === "timeLimitMinutes" || key === "categoryId" || key === "attemptsAllowed") {
      const category = categories.find((c) => c.id === next.categoryId)?.name ?? null;
      setStatus("settings", { tone: "done", text: settingsSummary(next.timeLimitMinutes, category, categories.length > 0, next.attemptsAllowed) });
    }
    if (copied) changed(next);
    else setValues(next);
  };
  const saveKey = (key: SettingKey) => (value: unknown) => saveAssessmentSettings(courseId, testId, { [SETTING_DB_KEYS[key]]: value });
  const tag = (key: SettingKey) => (different.has(key) ? <NotDefault /> : null);
  // Reset to defaults on open work: each field that differs waits like any other change.
  const holdDefaults = () => {
    const paper = !started;
    hold.calculator.put(defaults.calculator);
    hold.sheets.put(defaults.sheets);
    hold.release.put(defaults.release);
    hold.showAnswers.put(defaults.showAnswers);
    hold.practiceMissed.put(defaults.practiceMissed);
    hold.pointsBack.put(defaults.pointsBack);
    hold.pointsBackDays.put(defaults.pointsBackDays);
    hold.codeLockAfter.put(defaults.codeLockAfter);
    hold.lockOnLeave.put(defaults.lockOnLeave);
    hold.attemptCounts.put(defaults.attemptCounts);
    hold.attempts.put({ allowed: defaults.attemptsAllowed, wait: defaults.attemptWait }, attemptsShown);
    hold.categoryId.put(defaults.categoryId);
    if (paper) {
      hold.timeLimitMinutes.put(defaults.timeLimitMinutes);
      hold.shuffleQuestions.put(defaults.shuffleQuestions);
      hold.shuffleChoices.put(defaults.shuffleChoices);
      hold.oneAtATime.put(defaults.oneAtATime);
      hold.allowBack.put(defaults.allowBack);
    }
    work?.startOver();
  };
  const paperLocked = started || archived;

  return (
    <div className="space-y-6" data-testid="assessment-settings">
      <DefaultsBar courseId={courseId} testId={testId} different={different.size} started={started} disabled={archived} hold={work?.holding ? holdDefaults : undefined} />

      <Card title="Before they start">
        <div className="divide-y divide-slate-100 px-5">
          <InstructionsField courseId={courseId} testId={testId} initial={initial.instructionsHtml} files={initial.instructionsFiles} disabled={archived} />
          <AccessCodeField courseId={courseId} testId={testId} initial={initial.accessCode} disabled={archived} />
          <CodeLockField
            value={values.codeLockAfter}
            save={saveKey("codeLockAfter")} hold={hold.codeLockAfter}
            onChange={(v) => set("codeLockAfter", v)}
            disabled={archived}
            tag={tag("codeLockAfter")}
          />
        </div>
      </Card>

      <Card title="During the assessment">
        <div className="divide-y divide-slate-100 px-5">
          <TimeLimitField
            initial={values.timeLimitMinutes}
            save={saveKey("timeLimitMinutes")} hold={hold.timeLimitMinutes}
            onChange={(v) => set("timeLimitMinutes", v)}
            disabled={paperLocked}
            tag={tag("timeLimitMinutes")}
          />
          <SwitchField
            label="Shuffle questions"
            value={values.shuffleQuestions}
            save={saveKey("shuffleQuestions")} hold={hold.shuffleQuestions}
            onChange={(v) => set("shuffleQuestions", v)}
            disabled={paperLocked}
            tag={tag("shuffleQuestions")}
          />
          <SwitchField
            label="Shuffle answer choices"
            value={values.shuffleChoices}
            save={saveKey("shuffleChoices")} hold={hold.shuffleChoices}
            onChange={(v) => set("shuffleChoices", v)}
            disabled={paperLocked}
            tag={tag("shuffleChoices")}
          />
          <SwitchField
            label="Show one question at a time"
            value={values.oneAtATime}
            save={saveKey("oneAtATime")} hold={hold.oneAtATime}
            onChange={(v) => set("oneAtATime", v)}
            disabled={paperLocked}
            tag={tag("oneAtATime")}
            testId="one-at-a-time"
          >
            {values.oneAtATime && (
              <SwitchField
                label="Students can go back to earlier questions"
                hint="Off: each question locks once they move on."
                value={values.allowBack}
                save={saveKey("allowBack")} hold={hold.allowBack}
                onChange={(v) => set("allowBack", v)}
                disabled={paperLocked}
                tag={tag("allowBack")}
                nested
                testId="allow-back"
              />
            )}
          </SwitchField>
          {started && (
            <p className="py-3 text-sm text-slate-500">Students have started, so the time limit, shuffles and one-at-a-time can&rsquo;t change.</p>
          )}
          <SwitchField
            label="Lock students out if they leave"
            hint="The questions stay hidden until you let them back in. Turn this off for a quiz they take at home, when nobody can let them in. You still get alerts."
            value={values.lockOnLeave}
            save={saveKey("lockOnLeave")} hold={hold.lockOnLeave}
            onChange={(v) => set("lockOnLeave", v)}
            disabled={archived}
            tag={tag("lockOnLeave")}
            testId="lock-on-leave"
          />
          <ChoiceField
            legend="Calculator"
            hint="Students open it from the top of the page, in its own window."
            value={values.calculator}
            choices={CALCULATOR_CHOICES}
            save={saveKey("calculator")} hold={hold.calculator}
            onChange={(v) => set("calculator", v, true)}
            disabled={archived}
            tag={tag("calculator")}
            testId="calculator"
          />
          <SheetsField
            sheets={sheets}
            value={values.sheets}
            save={saveKey("sheets")} hold={hold.sheets}
            onChange={(v) => set("sheets", v, true)}
            disabled={archived}
            tag={tag("sheets")}
          />
        </div>
      </Card>

      {paper && <PaperAnswersCard courseId={courseId} testId={testId} numbers={paper.numbers} initial={paper.minutes} disabled={archived} />}

      <Card title="Grading and results">
        <div className="divide-y divide-slate-100 px-5">
          <CategoryField
            courseId={courseId}
            value={values.categoryId}
            categories={categories}
            save={(v) => saveAssessmentCategory(courseId, testId, v)}
            hold={hold.categoryId}
            onChange={(v) => set("categoryId", v)}
            disabled={archived}
            tag={tag("categoryId")}
          />
          {semesterRow}
          <ChoiceField
            legend="Show scores"
            value={values.release}
            choices={RESULTS_RELEASE_LABELS.map(([v, l]) => [v, v === "after_close" ? "After it closes" : l])}
            save={saveKey("release")} hold={hold.release}
            onChange={(v) => set("release", v, true)}
            disabled={archived}
            tag={tag("release")}
            testId="show-scores"
          >
            {soFar && (
              <p className="mt-3 rounded-lg bg-accent-50 px-3 py-2 text-sm text-slate-900" data-testid="so-far-setting">
                {soFar}
              </p>
            )}
          </ChoiceField>
          <SwitchField
            label="Also show which answers were right"
            hint={
              graded.hand > 0
                ? `Once a student’s final score is in${values.attemptsAllowed === 1 ? "." : ", and only after their last attempt."}`
                : values.attemptsAllowed === 1
                  ? undefined
                  : "Only after a student's last attempt."
            }
            value={values.showAnswers}
            save={saveKey("showAnswers")} hold={hold.showAnswers}
            onChange={(v) => set("showAnswers", v, true)}
            disabled={archived}
            tag={tag("showAnswers")}
            testId="show-answers"
          />
          <SwitchField
            label="Practice what you missed"
            hint={
              graded.hand > 0
                ? "Once a student’s final score is in, they can practice the skills that cost them points, with new questions."
                : "Once scores are out, each student can practice the skills that cost them points, with new questions."
            }
            value={values.practiceMissed}
            save={saveKey("practiceMissed")} hold={hold.practiceMissed}
            onChange={(v) => set("practiceMissed", v)}
            disabled={archived}
            tag={tag("practiceMissed")}
            testId="practice-missed"
          />
          {values.practiceMissed && (
            <PointsBack
              values={values}
              initial={initial}
              earners={backEarners}
              graded={values.categoryId !== null || categories.length === 0}
              hold={hold}
              saveKey={saveKey}
              onChange={set}
              disabled={archived}
              tag={tag}
            />
          )}
        </div>
      </Card>

      <Card title="Attempts">
        <div className="divide-y divide-slate-100 px-5">
          <ChoiceField
            legend="Attempts allowed"
            hint={
              values.attemptsAllowed === 1
                ? "You can still give one student another attempt on a period's results."
                : "Each attempt gets new questions or a new order, and asks for the access code again."
            }
            value={attemptsKey(values.attemptsAllowed)}
            choices={attemptsChoices(values.attemptsAllowed)}
            save={(k) => saveAttempts(courseId, testId, fromAttemptsKey(k), values.attemptWait)}
            hold={heldAttempts((k) => ({ allowed: fromAttemptsKey(k), wait: values.attemptWait }))}
            onChange={(k) => set("attemptsAllowed", fromAttemptsKey(k))}
            disabled={archived}
            tag={tag("attemptsAllowed")}
            testId="attempts-allowed"
          />
          {values.attemptsAllowed !== 1 && (
            <ChoiceField<AttemptWait>
              legend="Wait between attempts"
              hint="Until the next school day uses the class's school calendar."
              value={values.attemptWait}
              choices={ATTEMPT_WAIT_LABELS}
              save={(v) => saveAttempts(courseId, testId, values.attemptsAllowed, v)}
              hold={heldAttempts((v) => ({ allowed: values.attemptsAllowed, wait: v as AttemptWait })) as Hold<AttemptWait>}
              onChange={(v) => set("attemptWait", v)}
              disabled={archived}
              tag={tag("attemptWait")}
              testId="attempt-wait"
            />
          )}
          <ChoiceField<AttemptCounts>
            legend="The score that counts"
            hint={values.attemptsAllowed === 1 ? "Only matters when you give a student another attempt." : undefined}
            value={values.attemptCounts}
            choices={ATTEMPT_COUNTS_LABELS}
            save={(v) => saveAttemptCounts(courseId, testId, v)}
            hold={hold.attemptCounts}
            onChange={(v) => set("attemptCounts", v)}
            disabled={archived}
            tag={tag("attemptCounts")}
            testId="attempt-counts"
          />
        </div>
      </Card>

      {offer.length > 0 && !work?.edits.length && (
        <AlsoChange
          courseId={courseId}
          testId={testId}
          periods={offer}
          onDone={() => setOffer([])}
        />
      )}
    </div>
  );
}

/** Whether the practice earns points back, how much, and for how long. */
function PointsBack({
  values,
  initial,
  earners,
  graded,
  hold,
  saveKey,
  onChange,
  disabled,
  tag,
}: {
  values: ItemSettings;
  initial: ItemSettings;
  earners: number;
  graded: boolean;
  hold: ReturnType<typeof settingHolds>;
  saveKey: (key: SettingKey) => (value: unknown) => Promise<SaveResult>;
  onChange: <K extends SettingKey>(key: K, value: ItemSettings[K]) => void;
  disabled: boolean;
  tag: (key: SettingKey) => React.ReactNode;
}) {
  const share = useAutosave(saveKey("pointsBack"), { hold: hold.pointsBack as Hold<unknown> });
  const days = useAutosave(saveKey("pointsBackDays"), { hold: hold.pointsBackDays as Hold<unknown> });
  const differs = values.pointsBack !== initial.pointsBack || values.pointsBackDays !== initial.pointsBackDays;
  return (
    <PointsBackField
      share={values.pointsBack}
      days={values.pointsBackDays}
      disabled={disabled}
      onShare={(v) => {
        onChange("pointsBack", v);
        share.saveNow(v);
      }}
      onDays={(v) => {
        onChange("pointsBackDays", v);
        days.saveNow(v);
      }}
      shareTag={tag("pointsBack")}
      daysTag={tag("pointsBackDays")}
      saved={
        <>
          <SavedCheck state={share.state} error={share.error} />
          <SavedCheck state={days.state} error={days.error} />
        </>
      }
    >
      {values.pointsBack > 0 && !graded && (
        <p className="text-slate-700" data-testid="points-back-not-graded">
          This one is Not graded, so there&rsquo;s no grade for the points to change. Pick a gradebook category above to use them.
        </p>
      )}
      {earners > 0 && differs && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-900" data-testid="points-back-warning">
          {earners === 1 ? "1 student has" : `${earners} students have`} already earned points back. Changing this changes {earners === 1 ? "that grade" : "those grades"}.
        </p>
      )}
    </PointsBackField>
  );
}

/** Answers on paper: handed to the teacher, or photos after they submit. */
function PaperAnswersCard({ courseId, testId, numbers, initial, disabled }: { courseId: string; testId: string; numbers: number[]; initial: number | null; disabled: boolean }) {
  const work = useOpenWork();
  const hold = holdFor(
    work,
    settingSpec<number | null>("paper_upload_minutes", "Paper answers", initial, (v) => (v === null ? "Students hand in the paper" : `Students upload photos, ${v} ${v === 1 ? "minute" : "minutes"}`)),
  );
  useSettled([hold]);
  const id = useId();
  const [value, setValue] = useState(hold.start);
  const [text, setText] = useState(String(hold.start ?? PAPER_MINUTES));
  const save = useAutosave((v: number | null) => saveAssessmentSettings(courseId, testId, { paper_upload_minutes: v }), { hold });
  const typed = /^\d{1,3}$/.test(text.trim()) ? toPaperMinutes(Number(text)) : null;
  const choose = (v: number | null) => {
    setValue(v);
    save.saveNow(v);
  };
  const option = (on: boolean, label: string, hint: string) => (
    <label className="flex items-start gap-3 text-slate-800">
      <input
        type="radio"
        name={`${id}-paper`}
        checked={(value !== null) === on}
        disabled={disabled}
        onChange={() => choose(on ? (typed ?? PAPER_MINUTES) : null)}
        className="mt-1 size-4 shrink-0 accent-brand-600"
      />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-sm text-slate-600">{hint}</span>
      </span>
    </label>
  );
  return (
    <Card title="Paper answers">
      <div role="radiogroup" aria-labelledby={`${id}-ask`} className="space-y-3 px-5 py-4" data-testid="paper-answers">
        <p id={`${id}-ask`} className="text-sm text-slate-700">
          {numbers.length ? `${questionsText(numbers)} ${numbers.length === 1 ? "is" : "are"} answered on paper.` : "Some questions are answered on paper."} How do you get the pages?
        </p>
        {option(false, "Students hand in the paper", "You collect the pages. Nobody needs a phone during the test.")}
        {option(true, "Students upload photos", "After they submit the test, they take a photo of each page.")}
        {value !== null && (
          <div className="flex flex-wrap items-center gap-2 pl-7 text-sm text-slate-700">
            <label htmlFor={`${id}-minutes`} className="font-medium">
              Time to upload
            </label>
            <span className="w-20">
              <input
                id={`${id}-minutes`}
                inputMode="numeric"
                className={`${inputClass} mt-0 text-right`}
                value={text}
                disabled={disabled}
                aria-invalid={typed === null || undefined}
                onChange={(e) => {
                  setText(e.target.value);
                  const v = /^\d{1,3}$/.test(e.target.value.trim()) ? toPaperMinutes(Number(e.target.value)) : null;
                  if (v !== null) {
                    setValue(v);
                    save.schedule(v);
                  }
                }}
                onBlur={() => typed !== null && save.saveNow()}
              />
            </span>
            minutes after they submit
          </div>
        )}
        {value !== null && typed === null ? <p className="text-xs font-medium text-red-700">Not saved: 1 to 120 minutes.</p> : <SavedCheck state={save.state} error={save.error} />}
      </div>
    </Card>
  );
}

type Attempts = { allowed: number | null; wait: AttemptWait };

/** Each setting's part in Save changes: how it's sent, and how it reads in See changes. */
function settingHolds(work: ReturnType<typeof useOpenWork>, saved: ItemSettings, sheets: Sheet[], categories: { id: string; name: string }[]) {
  const one = <K extends SettingKey>(key: K, label: string, text: (v: ItemSettings[K]) => string) => holdFor(work, settingSpec(SETTING_DB_KEYS[key], label, saved[key], text));
  const attempts: FieldSpec<Attempts> = {
    key: "attempts",
    op: "attempts",
    parts: true,
    saved: { allowed: saved.attemptsAllowed, wait: saved.attemptWait },
    send: (v) => v,
    read: (sent) => sent as Attempts,
    lines: (was, now) => {
      const count = (n: number | null) => (n === null ? "Unlimited" : String(n));
      return [
        ...(was.allowed !== now.allowed ? [{ label: "Attempts allowed", was: count(was.allowed), now: count(now.allowed) }] : []),
        ...(was.wait !== now.wait ? [{ label: "Wait between attempts", was: labelOf(ATTEMPT_WAIT_LABELS, was.wait), now: labelOf(ATTEMPT_WAIT_LABELS, now.wait) }] : []),
      ];
    },
  };
  return {
    timeLimitMinutes: one("timeLimitMinutes", "Time limit", (v) => `${v} ${v === 1 ? "minute" : "minutes"}`),
    shuffleQuestions: one("shuffleQuestions", "Shuffle questions", onOff),
    shuffleChoices: one("shuffleChoices", "Shuffle answer choices", onOff),
    oneAtATime: one("oneAtATime", "Show one question at a time", onOff),
    allowBack: one("allowBack", "Students can go back to earlier questions", onOff),
    lockOnLeave: one("lockOnLeave", "Lock students out if they leave", onOff),
    calculator: one("calculator", "Calculator", (v) => labelOf(CALCULATOR_CHOICES, v)),
    sheets: one("sheets", "Reference sheets", (v) => sheetNames(sheets, v)),
    release: one("release", "Show scores", (v) => labelOf(RESULTS_RELEASE_LABELS, v)),
    showAnswers: one("showAnswers", "Also show which answers were right", onOff),
    practiceMissed: one("practiceMissed", "Practice what you missed", onOff),
    pointsBack: one("pointsBack", "Practice earns points back", shareText),
    pointsBackDays: one("pointsBackDays", "Time to earn points back", daysText),
    codeLockAfter: one("codeLockAfter", "Lock after wrong codes", (v) => (v === null ? "Off" : `After ${v}`)),
    attemptCounts: holdFor(work, plainSpec<AttemptCounts>("attempt_counts", "The score that counts", saved.attemptCounts, (v) => labelOf(ATTEMPT_COUNTS_LABELS, v))),
    attempts: holdFor(work, attempts),
    categoryId: holdFor(work, categorySpec(saved.categoryId, categories)),
  };
}

export const labelOf = <T extends string>(choices: readonly (readonly [T, string])[], value: T) => choices.find(([v]) => v === value)?.[1] ?? value;
export const sheetNames = (sheets: Sheet[], ids: string[]) => ids.map((id) => sheets.find((s) => s.id === id)?.title ?? id).join(", ") || "None";
export const categorySpec = (saved: string | null, categories: { id: string; name: string }[]) =>
  plainSpec<string | null>("category", "Gradebook category", saved, (v) => (v === null ? "Not graded" : (categories.find((c) => c.id === v)?.name ?? "Another category")));
/** Instructions on any kind of work. */
export const instructionsSpec = (saved: string): FieldSpec<string> => ({
  ...settingSpec("instructions_html", "Instructions", saved, wordsOf),
  lines: (was, now) => textChange("Instructions", was, now),
});

export function NotDefault() {
  return (
    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600" data-testid="not-default">
      not the default
    </span>
  );
}

function DefaultsBar({
  courseId,
  testId,
  different,
  started,
  disabled,
  hold,
}: {
  courseId: string;
  testId: string;
  different: number;
  started: boolean;
  disabled: boolean;
  /** On open work: puts the defaults with the changes that wait. */
  hold?: () => void;
}) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700" data-testid="defaults-bar">
      <span className="min-w-0 flex-1">{defaultsBarText(different)}</span>
      {different > 0 && !disabled && !asking && (
        <button type="button" className={secondaryButtonClass} onClick={() => setAsking(true)}>
          Reset to defaults
        </button>
      )}
      {asking && (
        <>
          <span className="w-full text-slate-600 sm:w-auto">
            Put {different === 1 ? "it" : `all ${different}`} back to your course defaults?
            {started ? " The time limit and shuffles stay: students have started." : ""}
          </span>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={pending} aria-busy={pending}
            onClick={async () => {
              if (hold) return hold();
              setPending(true);
              const r = await reach(resetToDefaults(courseId, testId, started));
              setPending(false);
              if (r.error) return setError(r.error);
              setAsking(false);
              setError(null);
              toast({ message: r.message ?? "Back to your course defaults." });
            }}
          >
            {pending ? "Resetting…" : "Reset"}
          </button>
          <button type="button" className={secondaryButtonClass} onClick={() => setAsking(false)}>
            Cancel
          </button>
        </>
      )}
      <Link href={classSettingsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
        Edit course defaults
      </Link>
      {error && <span className="w-full text-xs font-medium text-red-700">{error}</span>}
    </div>
  );
}

function AlsoChange({ courseId, testId, periods, onDone }: { courseId: string; testId: string; periods: UnopenedPeriod[]; onDone: () => void }) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="also-change">
      <span className="min-w-0 flex-1">
        Periods you&rsquo;ve assigned keep the settings they were assigned with. {alsoChangeText(periods.map((p) => p.label))}
      </span>
      <button
        type="button"
        className={primaryButtonClass}
        disabled={pending} aria-busy={pending}
        onClick={async () => {
          setPending(true);
          const r = await reach(copySettingsToPeriods(courseId, testId, periods.map((p) => p.id)));
          setPending(false);
          if (r.error) return setError(r.error);
          toast({ message: r.message ?? "Updated." });
          onDone();
        }}
      >
        {pending ? "Changing…" : periods.length === 1 ? "Change it" : "Change them"}
      </button>
      <button type="button" className={secondaryButtonClass} onClick={onDone}>
        Keep as they are
      </button>
      {error && <span className="w-full text-xs font-medium text-red-700">{error}</span>}
    </div>
  );
}

// Fields ---------------------------------------------------------------------------

export function Row({ label, htmlFor, hint, tag, saved, children }: { label: string; htmlFor?: string; hint?: string; tag?: React.ReactNode; saved?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[15rem_1fr] sm:items-start">
      <div>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
            {label}
          </label>
        ) : (
          <span className="text-sm font-medium text-slate-700">{label}</span>
        )}
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        {children}
        {tag}
        {saved}
      </div>
    </div>
  );
}

function InstructionsField({ courseId, testId, initial, files, disabled }: { courseId: string; testId: string; initial: string; files: FileMap; disabled: boolean }) {
  const uploads = useFileUploads(files);
  const hold = useHold(instructionsSpec(initial));
  const [start] = useState(hold.start);
  const save = useAutosave(useCarefulSave("test", courseId, testId, initial), { delay: 1000, hold });
  return (
    <div className="py-4" data-testid="instructions-field">
      {disabled ? (
        <p className="text-sm text-slate-500">Instructions can&rsquo;t change while it&rsquo;s archived.</p>
      ) : (
        <FullEditor
          level="full"
          label="Instructions (optional)"
          value={start}
          onChange={(html) => save.schedule(html)}
          onBlur={() => save.saveNow()}
          placeholder="What students read before they start"
          testId="instructions-editor"
          files={uploads}
        />
      )}
      <div className="mt-1 min-h-5">
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </div>
  );
}

function AccessCodeField({ courseId, testId, initial, disabled }: { courseId: string; testId: string; initial: string | null; disabled: boolean }) {
  const id = useId();
  const hold = useHold(plainSpec<string | null>("code", "Access code", initial, (v) => v ?? "None"));
  const [on, setOn] = useState(hold.start !== null);
  const [code, setCode] = useState(hold.start ?? "");
  const problem = on ? accessCodeProblem(code) : null;
  const save = useAutosave(async (value: string | null): Promise<SaveResult> => {
    const r = await saveAccessCode(courseId, testId, value);
    return r.error ? { error: r.error, retry: r.retry } : undefined;
  }, { hold });
  return (
    <Row
      label="Require an access code"
      htmlFor={`${id}-switch`}
      hint="Students type it to start. Put it on the board when it's time."
      saved={problem ? <span className="text-xs font-medium text-red-700">Not saved: {problem}</span> : <SavedCheck state={save.state} error={save.error} />}
    >
      <input
        id={`${id}-switch`}
        type="checkbox"
        role="switch"
        checked={on}
        disabled={disabled}
        data-testid="access-code-switch"
        onChange={(e) => {
          setOn(e.target.checked);
          if (e.target.checked) {
            const fresh = code && !accessCodeProblem(code) ? code : newAccessCode();
            setCode(fresh);
            save.saveNow(fresh);
          } else {
            save.saveNow(null);
          }
        }}
        className="size-4 accent-brand-600"
      />
      <span className="text-sm text-slate-600">{on ? "On" : "Off"}</span>
      {on && (
        <>
          <label htmlFor={`${id}-code`} className="sr-only">
            Access code
          </label>
          <input
            id={`${id}-code`}
            value={code}
            disabled={disabled}
            maxLength={12}
            autoComplete="off"
            spellCheck={false}
            data-testid="access-code"
            aria-invalid={problem ? true : undefined}
            onChange={(e) => {
              const v = cleanAccessCode(e.target.value);
              setCode(v);
              if (!accessCodeProblem(v)) save.schedule(v);
            }}
            onBlur={() => !problem && save.saveNow()}
            className={`${inputClass} mt-0 w-36 font-mono tracking-widest`}
          />
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={disabled}
            onClick={() => {
              const fresh = newAccessCode();
              setCode(fresh);
              save.saveNow(fresh);
            }}
          >
            New code
          </button>
        </>
      )}
    </Row>
  );
}

/** "Lock after N wrong codes" (only matters with an access code). */
function CodeLockField({
  value,
  save: saveValue,
  hold,
  onChange,
  disabled,
  tag,
}: {
  value: number | null;
  save: (v: number | null) => Promise<SaveResult>;
  /** On work students can open: its change waits for Save changes. */
  hold?: Hold<number | null>;
  onChange: (v: number | null) => void;
  disabled: boolean;
  tag: React.ReactNode;
}) {
  const save = useAutosave(saveValue, { hold });
  return (
    <Row
      label="Lock after wrong codes"
      hint="With an access code. On: after that many wrong codes, a student waits for you to let them try again (live view or Results). Off: after a wrong code, a student waits 2 seconds before trying again."
      tag={tag}
    >
      <CodeLockControl
        label="Lock after wrong codes"
        value={value}
        disabled={disabled}
        saved={<SavedCheck state={save.state} error={save.error} />}
        onChange={(v, now) => {
          onChange(v);
          if (now) save.saveNow(v);
          else save.schedule(v);
        }}
      />
    </Row>
  );
}

function TimeLimitField({
  initial,
  save: saveValue,
  hold,
  onChange,
  disabled,
  tag,
}: {
  initial: number;
  save: (v: number) => Promise<SaveResult>;
  /** On work students can open: its change waits for Save changes. */
  hold?: Hold<number>;
  onChange: (v: number) => void;
  disabled: boolean;
  tag: React.ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState(String(initial));
  const save = useAutosave(saveValue, { hold });
  const n = Number(text);
  const valid = /^\d{1,3}$/.test(text.trim()) && n >= 1 && n <= 300;
  return (
    <Row
      label="Time limit"
      htmlFor={id}
      tag={tag}
      saved={valid ? <SavedCheck state={save.state} error={save.error} /> : <span className="text-xs font-medium text-red-700">Not saved: 1 to 300 minutes.</span>}
    >
      <span className="flex items-center gap-2 text-sm text-slate-700">
        <input
          id={id}
          inputMode="numeric"
          className={`${inputClass} mt-0 w-20 text-right`}
          value={text}
          disabled={disabled}
          aria-invalid={!valid || undefined}
          data-testid="time-limit"
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (/^\d{1,3}$/.test(e.target.value.trim()) && v >= 1 && v <= 300) {
              onChange(v);
              save.schedule(v);
            }
          }}
          onBlur={() => valid && save.saveNow()}
        />
        minutes
      </span>
    </Row>
  );
}

export function SwitchField({
  label,
  hint,
  value,
  save: saveValue,
  hold,
  onChange,
  disabled,
  tag,
  nested = false,
  testId,
  children,
}: {
  label: string;
  hint?: string;
  value: boolean;
  save: (v: boolean) => Promise<SaveResult>;
  /** On work students can open: its change waits for Save changes. */
  hold?: Hold<boolean>;
  onChange: (v: boolean) => void;
  disabled: boolean;
  tag: React.ReactNode;
  nested?: boolean;
  testId?: string;
  children?: React.ReactNode;
}) {
  const id = useId();
  const save = useAutosave(saveValue, { hold });
  const control = (
    <>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={value}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => {
          onChange(e.target.checked);
          save.saveNow(e.target.checked);
        }}
        className="size-4 accent-brand-600"
      />
      <span className="text-sm text-slate-600">{value ? "On" : "Off"}</span>
    </>
  );
  if (nested) {
    return (
      <div className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label htmlFor={id} className="text-sm font-medium text-slate-700">
            {label}
          </label>
          {control}
          {tag}
          <SavedCheck state={save.state} error={save.error} />
        </div>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
    );
  }
  return (
    <Row label={label} htmlFor={id} hint={hint} tag={tag} saved={<SavedCheck state={save.state} error={save.error} />}>
      {control}
      {children}
    </Row>
  );
}

export function ChoiceField<T extends string>({
  legend,
  hint,
  value,
  choices,
  save: saveValue,
  hold,
  onChange,
  disabled,
  tag,
  testId,
  children,
}: {
  legend: string;
  hint?: string;
  value: T;
  choices: [T, string][];
  save: (v: T) => Promise<SaveResult>;
  /** On work students can open: its change waits for Save changes. */
  hold?: Hold<T>;
  onChange: (v: T) => void;
  disabled: boolean;
  tag: React.ReactNode;
  testId?: string;
  /** Under the choices. */
  children?: React.ReactNode;
}) {
  const id = useId();
  const save = useAutosave(saveValue, { hold });
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[15rem_1fr] sm:items-start">
      <div>
        <span id={`${id}-legend`} className="text-sm font-medium text-slate-700">
          {legend}
        </span>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      <div>
      <div role="radiogroup" aria-labelledby={`${id}-legend`} className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-800" data-testid={testId}>
        {choices.map(([v, label]) => (
          <label key={v} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-choice`}
              value={v}
              checked={value === v}
              disabled={disabled}
              onChange={() => {
                onChange(v);
                save.saveNow(v);
              }}
              className="accent-brand-600"
            />
            {label}
          </label>
        ))}
        {tag}
        <SavedCheck state={save.state} error={save.error} />
      </div>
      {children}
      </div>
    </div>
  );
}

export function SheetsField({
  sheets,
  value,
  save: saveValue,
  hold,
  onChange,
  disabled,
  tag,
}: {
  sheets: Sheet[];
  value: string[];
  save: (v: string[]) => Promise<SaveResult>;
  /** On work students can open: its change waits for Save changes. */
  hold?: Hold<string[]>;
  onChange: (v: string[]) => void;
  disabled: boolean;
  tag: React.ReactNode;
}) {
  const id = useId();
  const save = useAutosave(saveValue, { hold });
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[15rem_1fr] sm:items-start">
      <span id={`${id}-legend`} className="text-sm font-medium text-slate-700">
        Reference sheets
      </span>
      <div role="group" aria-labelledby={`${id}-legend`} className="flex flex-wrap items-center gap-2 text-sm" data-testid="sheets">
        {sheets.map((s) => {
          const on = value.includes(s.id);
          return (
            <label
              key={s.id}
              className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 ${on ? "border-brand-500 bg-brand-50 text-brand-900" : "border-slate-300 text-slate-700"}`}
            >
              <input
                type="checkbox"
                checked={on}
                disabled={disabled}
                onChange={(e) => {
                  // Keep the registry's order.
                  const next = sheets.map((x) => x.id).filter((x) => (x === s.id ? e.target.checked : value.includes(x)));
                  onChange(next);
                  save.saveNow(next);
                }}
                className="accent-brand-600"
              />
              {s.title}
            </label>
          );
        })}
        {tag}
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </div>
  );
}

export function CategoryField({
  courseId,
  value,
  categories,
  save: saveValue,
  hold,
  onChange,
  disabled,
  tag,
}: {
  courseId: string;
  value: string | null;
  categories: { id: string; name: string; weight: number }[];
  save: (v: string | null) => Promise<SaveResult>;
  /** On work students can open: its change waits for Save changes. */
  hold?: Hold<string | null>;
  onChange: (v: string | null) => void;
  disabled: boolean;
  tag: React.ReactNode;
}) {
  const id = useId();
  // A change that's refused (graded work keeps a category) goes back to what's saved.
  const saved = useRef(value);
  const change = useRef(onChange);
  useEffect(() => {
    change.current = onChange;
  }, [onChange]);
  const save = useAutosave(async (v: string | null) => {
    const r = await saveValue(v);
    if (!r?.error) saved.current = v;
    else if (r.retry === false) change.current(saved.current);
    return r;
  }, { hold });
  if (categories.length === 0) {
    return (
      <Row label="Gradebook category">
        <span className="text-sm text-slate-600" data-testid="no-categories">
          Counts in Grades. To sort it into a category or mark it Not graded,{" "}
          <Link href={classSettingsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
            set up gradebook categories
          </Link>
          .
        </span>
      </Row>
    );
  }
  return (
    <Row label="Gradebook category" htmlFor={id} tag={tag} saved={<SavedCheck state={save.state} error={save.error} />}>
      <select
        id={id}
        className={`${inputClass} mt-0 w-auto`}
        value={value ?? ""}
        disabled={disabled}
        data-testid="category"
        onChange={(e) => {
          const v = e.target.value || null;
          onChange(v);
          save.saveNow(v);
        }}
      >
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({c.weight}%)
          </option>
        ))}
        <option value="">Not graded</option>
      </select>
    </Row>
  );
}
