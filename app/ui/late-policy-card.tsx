"use client";

import { reach } from "@/app/ui/reach";
import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { SchoolSets } from "@/app/ui/school-sets";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useInBrowser } from "@/app/ui/local-time";
import { useToast } from "@/app/ui/toast";
import { applyLatePolicy, discardLatePolicyDraft, saveLatePolicyDraft } from "@/lib/late-policy-actions";
import { LateChoiceField } from "@/app/ui/late-choice";
import { applyLabel, lateChoiceOf, parsePercent, policyExamples, policyIsOn, withLateChoice, type LateChoice, type LatePolicy, type LatePolicyState } from "@/lib/late-policy";

// Class settings › Late and missing work (docs/one-page-builder-design.md §8.1,
// §9.2). The form saves as it's typed, as a draft: no grade changes until
// "Apply to N grades", the one explicit Apply in the app. "Undo changes"
// puts the form back to what's applied.

type Texts = { missing_percent: string; late_percent: string; lowest_percent: string };

const textsOf = (p: LatePolicy): Texts => ({
  missing_percent: String(p.missing_percent),
  late_percent: String(p.late_percent),
  lowest_percent: String(p.lowest_percent),
});

const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function LatePolicyCard({ courseId, initial, fixed = false }: { courseId: string; initial: LatePolicyState; /** The school decides what happens to late work in every class. */ fixed?: boolean }) {
  const toast = useToast();
  const [state, setState] = useState(initial);
  const [form, setForm] = useState<LatePolicy>(initial.form);
  const [texts, setTexts] = useState<Texts>(() => textsOf(initial.form));
  const [busy, setBusy] = useState<"apply" | "undo" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const save = useAutosave(async (p: LatePolicy) => {
    const result = await saveLatePolicyDraft(courseId, p);
    if (result.state) setState(result.state);
    return result;
  });

  const missingOk = parsePercent(texts.missing_percent) !== null;
  const choice = lateChoiceOf(form);
  // The school's "no credit" is 100% off, so it holds beside a grade for missing work.
  const noCredit = fixed && form.late_on && form.late_percent >= 100;
  const lateOk = choice !== "off" || parsePercent(texts.late_percent, { aboveMin: true }) !== null;
  const lowestOk = parsePercent(texts.lowest_percent) !== null;

  const change = (next: Partial<LatePolicy>, nextTexts?: Partial<Texts>, now = false) => {
    const t = { ...texts, ...nextTexts };
    const p = { ...form, ...next };
    setTexts(t);
    setForm(p);
    const ok =
      parsePercent(t.missing_percent) !== null &&
      (lateChoiceOf(p) !== "off" || parsePercent(t.late_percent, { aboveMin: true }) !== null) &&
      parsePercent(t.lowest_percent) !== null;
    if (!ok) return;
    if (now) save.saveNow(p);
    else save.schedule(p);
  };
  const percent = (key: keyof Texts, text: string, aboveMin = false) => {
    const n = parsePercent(text, { aboveMin });
    change(n === null ? {} : { [key]: n }, { [key]: text });
  };

  const choose = (to: LateChoice) => {
    const p = withLateChoice(form, to);
    change(p, { late_percent: String(p.late_percent) }, true);
  };

  const ids = { missing: useId(), missingPct: useId(), latePct: useId(), interval: useId(), lowest: useId() };
  const examples = policyExamples(form);
  const saving = save.state === "saving";
  // Until the page is ready a tick or a typed number would be lost: say so by being off.
  const ready = useInBrowser();

  return (
    <Card title="Late and missing work">
      <div className="space-y-5 px-5 py-4" data-testid="late-policy">
        <p className="text-sm text-slate-600">
          One policy for the whole class: practice, labs and assessments. Students with their own window or more time to hand in
          aren&rsquo;t late.
        </p>

        {fixed && <SchoolSets>A grade for missing work is still yours to choose.</SchoolSets>}
        <LateChoiceField value={noCredit ? "none" : choice} disabled={!ready || fixed} onChange={choose}>
          {choice === "off" && !noCredit && (
            <div className="space-y-2 text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.latePct} className="sr-only">
                  Percent off
                </label>
                <input
                  id={ids.latePct}
                  inputMode="decimal"
                  className={`${inputClass} mt-0 w-20 text-right`}
                  value={texts.late_percent}
                  aria-invalid={!lateOk || undefined}
                  onChange={(e) => percent("late_percent", e.target.value, true)}
                  onBlur={() => lateOk && save.saveNow()}
                  data-testid="late-percent"
                />
                <span>% off for each</span>
                <label htmlFor={ids.interval} className="sr-only">
                  Day or hour
                </label>
                <select
                  id={ids.interval}
                  className={`${inputClass} mt-0 w-auto`}
                  value={form.late_interval}
                  onChange={(e) => change({ late_interval: e.target.value === "hour" ? "hour" : "day" }, undefined, true)}
                  data-testid="late-interval"
                >
                  <option value="day">day</option>
                  <option value="hour">hour</option>
                </select>
                <span>late (part of a {form.late_interval} counts as a whole one)</span>
                {!lateOk && <span className="text-xs font-medium text-red-700">Not saved: more than 0, up to 100.</span>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.lowest}>Lowest possible grade</label>
                <input
                  id={ids.lowest}
                  inputMode="decimal"
                  className={`${inputClass} mt-0 w-20 text-right`}
                  value={texts.lowest_percent}
                  aria-invalid={!lowestOk || undefined}
                  onChange={(e) => percent("lowest_percent", e.target.value)}
                  onBlur={() => lowestOk && save.saveNow()}
                  data-testid="lowest-percent"
                />
                %{!lowestOk && <span className="text-xs font-medium text-red-700">Not saved: 0 to 100.</span>}
              </div>
            </div>
          )}
        </LateChoiceField>

        <fieldset className="space-y-3" disabled={!ready}>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id={ids.missing}
              type="checkbox"
              role="switch"
              className="size-4 accent-brand-600"
              checked={form.missing_on}
              // A grade for missing work goes with full credit or points off, never with "No credit":
              // the choice above moves to full credit, and stays there when this is turned off again.
              onChange={(e) => change({ ...withLateChoice(form, choice === "none" && !fixed ? "full" : choice), missing_on: e.target.checked }, undefined, true)}
              data-testid="missing-on"
            />
            <label htmlFor={ids.missing} className="text-sm font-medium text-slate-800">
              Give a grade for missing work
            </label>
          </div>
          {form.missing_on && (
            <div className="ml-7 flex flex-wrap items-center gap-2 text-sm text-slate-700">
              <label htmlFor={ids.missingPct}>Grade once Due passes with nothing handed in</label>
              <input
                id={ids.missingPct}
                inputMode="decimal"
                className={`${inputClass} mt-0 w-20 text-right`}
                value={texts.missing_percent}
                aria-invalid={!missingOk || undefined}
                onChange={(e) => percent("missing_percent", e.target.value)}
                onBlur={() => missingOk && save.saveNow()}
                data-testid="missing-percent"
              />
              %{!missingOk && <span className="text-xs font-medium text-red-700">Not saved: 0 to 100.</span>}
            </div>
          )}
        </fieldset>

        {examples.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600" data-testid="late-policy-examples">
            {examples.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <SavedCheck state={save.state} error={save.error} />
        </div>

        {state.pending ? (
          <div
            className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            data-testid="late-policy-pending"
            role="status"
          >
            <span className="min-w-0 flex-1">
              <strong className="font-semibold">Not applied yet.</strong>{" "}
              {state.changes
                ? `Applying changes ${state.changes} ${state.changes === 1 ? "grade" : "grades"} students already have.`
                : "No grade students have now would change; new grades will follow it."}
            </span>
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={busy !== null || saving}
              data-testid="late-policy-undo"
              onClick={async () => {
                setBusy("undo");
                const result = await reach(discardLatePolicyDraft(courseId));
                setBusy(null);
                if (result.error || !result.state) return setActionError(result.error ?? "Couldn't undo.");
                setActionError(null);
                setState(result.state);
                setForm(result.state.form);
                setTexts(textsOf(result.state.form));
              }}
            >
              {busy === "undo" ? "Undoing…" : "Undo changes"}
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={busy !== null || saving}
              data-testid="late-policy-apply"
              onClick={async () => {
                setBusy("apply");
                const result = await reach(applyLatePolicy(courseId));
                setBusy(null);
                if (result.error || !result.state) return setActionError(result.error ?? "Couldn't apply.");
                setActionError(null);
                setState(result.state);
                const n = result.state.lastApply?.gradesChanged ?? 0;
                toast({ message: n ? `Applied. ${n} ${n === 1 ? "grade" : "grades"} changed.` : "Applied." });
              }}
            >
              {busy === "apply" ? "Applying…" : applyLabel(state.changes)}
            </button>
          </div>
        ) : (
          <p className="text-sm text-slate-600" data-testid="late-policy-applied">
            {state.lastApply ? (
              <>
                <span className="font-medium text-emerald-800">✓ Applied {dateText(state.lastApply.appliedAt)}</span>
                {` · changed ${state.lastApply.gradesChanged} ${state.lastApply.gradesChanged === 1 ? "grade" : "grades"}`}
                {!policyIsOn(state.applied) && ". No policy: late work gets 0 until you adjust it, and missing work gets 0."}
              </>
            ) : (
              "No policy yet: late work gets 0 until you adjust it, and missing work gets 0."
            )}
          </p>
        )}
        {actionError && <p className="text-xs font-medium text-red-700">{actionError}</p>}
      </div>
    </Card>
  );
}
