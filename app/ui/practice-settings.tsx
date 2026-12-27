"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import type { FileMap } from "@/lib/rich-render";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCarefulSave } from "@/app/ui/careful-save";
import { useSetTabStatus } from "@/app/ui/builder-shell";
import { CategoryField, categorySpec, ChoiceField, instructionsSpec, labelOf, NotDefault, SheetsField, sheetNames } from "@/app/ui/assessment-settings";
import { holdFor, settingSpec, useHold, useOpenWork, useSettled } from "@/app/ui/open-work";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { usePracticeCategory } from "@/app/ui/practice-shell";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useToast } from "@/app/ui/toast";
import { CALCULATOR_CHOICES, defaultsBarText, type Calculator } from "@/lib/assessment-page";
import { classSettingsPath } from "@/lib/paths";
import { PointsRow, SemesterRow } from "@/app/ui/item-grading";
import { savePracticeCategory, savePracticeSettings } from "@/lib/practice-page-actions";
import type { ItemSemester } from "@/lib/semester-data";
import type { PracticeDefaults, PracticeSettings } from "@/lib/practice-page-data";
import { FULL_SCREEN_CHOICES, FULL_SCREEN_HINT, GRADING_RULE, practiceSettingsSummary } from "@/lib/practice-page";

// The practice's Settings tab (docs/one-page-builder-design.md §12.2): the
// course-defaults bar, Before they start (instructions), Grading (the
// category and the plain rule), Tools for students (calculator, reference
// sheets) and How practice works (nothing to set). Each change saves on its
// own; reference sheets and the calculator reach every period.

type Sheet = { id: string; title: string };
type Values = { calculator: Calculator; sheets: string[]; fullScreen: boolean; categoryId: string | null };

const sameSheets = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

export function PracticeSettingsTab({
  courseId,
  reviewId,
  initial,
  semester,
  defaults,
  categories,
  sheets,
  assigned,
  archived,
}: {
  courseId: string;
  reviewId: string;
  initial: PracticeSettings;
  semester: ItemSemester | null;
  defaults: PracticeDefaults;
  categories: { id: string; name: string; weight: number }[];
  sheets: Sheet[];
  /** Periods it's assigned to. */
  assigned: number;
  archived: boolean;
}) {
  const work = useOpenWork();
  const hold = {
    calculator: holdFor(work, settingSpec<Calculator>("calculator", "Calculator", initial.calculator, (v) => labelOf(CALCULATOR_CHOICES, v))),
    sheets: holdFor(work, settingSpec<string[]>("reference_sheet_ids", "Reference sheets", initial.sheets, (v) => sheetNames(sheets, v))),
    fullScreen: holdFor(work, settingSpec<boolean>("full_screen", "Full screen", initial.fullScreen, (v) => labelOf(FULL_SCREEN_CHOICES, v ? "required" : "not_required"))),
    categoryId: holdFor(work, categorySpec(initial.categoryId, categories)),
  };
  useSettled(Object.values(hold));
  const [values, setValues] = useState<Values>(() => ({
    calculator: hold.calculator.start,
    sheets: hold.sheets.start,
    fullScreen: hold.fullScreen.start,
    categoryId: hold.categoryId.start,
  }));
  const setStatus = useSetTabStatus();
  const { setCategoryId } = usePracticeCategory();
  const different = {
    calculator: values.calculator !== defaults.calculator,
    sheets: !sameSheets(values.sheets, defaults.sheets),
    fullScreen: values.fullScreen !== defaults.fullScreen,
    categoryId: values.categoryId !== defaults.categoryId,
  };
  const apply = (next: Values) => {
    setValues(next);
    const category = categories.find((c) => c.id === next.categoryId)?.name ?? null;
    setStatus("settings", { tone: "done", text: practiceSettingsSummary(category, categories.length > 0, next.calculator) });
    if (next.categoryId !== values.categoryId) setCategoryId(next.categoryId);
  };
  const set = <K extends keyof Values>(key: K, value: Values[K]) => apply({ ...values, [key]: value });
  const tag = (key: keyof Values) => (different[key] ? <NotDefault /> : null);

  return (
    <div className="space-y-6" data-testid="practice-settings">
      <DefaultsBar
        courseId={courseId}
        reviewId={reviewId}
        defaults={defaults}
        different={Object.values(different).filter(Boolean).length}
        disabled={archived}
        hold={
          work?.holding
            ? () => {
                hold.calculator.put(defaults.calculator);
                hold.sheets.put(defaults.sheets);
                hold.fullScreen.put(defaults.fullScreen);
                hold.categoryId.put(defaults.categoryId);
              }
            : undefined
        }
        onReset={() => apply({ calculator: defaults.calculator, sheets: defaults.sheets, fullScreen: defaults.fullScreen, categoryId: defaults.categoryId })}
      />

      <Card title="Before they start">
        <div className="px-5">
          <InstructionsField courseId={courseId} reviewId={reviewId} initial={initial.instructionsHtml} files={initial.instructionsFiles} disabled={archived} />
        </div>
      </Card>

      <Card title="Grading">
        <div className="divide-y divide-slate-100 px-5">
          <CategoryField
            courseId={courseId}
            value={values.categoryId}
            categories={categories}
            save={(v) => savePracticeCategory(courseId, reviewId, v)}
            hold={hold.categoryId}
            onChange={(v) => set("categoryId", v)}
            disabled={archived}
            tag={tag("categoryId")}
          />
          {(categories.length === 0 || values.categoryId !== null) && (
            <PointsRow courseId={courseId} activityId={initial.activityId} value={initial.points} disabled={archived} />
          )}
          <SemesterRow courseId={courseId} activityId={initial.activityId} semester={semester} disabled={archived} />
          <p className="py-4 text-sm text-slate-600" data-testid="grading-rule">
            {GRADING_RULE}
            {assigned > 0 && categories.length > 0 && " Periods already assigned keep whether they're graded."}
          </p>
        </div>
      </Card>

      <Card title="Tools for students" description="Every period gets the same tools.">
        <div className="divide-y divide-slate-100 px-5">
          <ChoiceField
            legend="Calculator"
            value={values.calculator}
            choices={CALCULATOR_CHOICES}
            save={(v) => savePracticeSettings(courseId, reviewId, { calculator: v })}
            hold={hold.calculator}
            onChange={(v) => set("calculator", v)}
            disabled={archived}
            tag={tag("calculator")}
            testId="calculator"
          />
          <SheetsField
            sheets={sheets}
            value={values.sheets}
            save={(v) => savePracticeSettings(courseId, reviewId, { reference_sheet_ids: v })}
            hold={hold.sheets}
            onChange={(v) => set("sheets", v)}
            disabled={archived}
            tag={tag("sheets")}
          />
        </div>
      </Card>

      <Card title="While they practice">
        <div className="px-5">
          <ChoiceField
            legend="Full screen"
            hint={FULL_SCREEN_HINT[values.fullScreen ? "required" : "not_required"]}
            value={values.fullScreen ? "required" : "not_required"}
            choices={FULL_SCREEN_CHOICES}
            save={(v) => savePracticeSettings(courseId, reviewId, { full_screen: v === "required" })}
            hold={{
              ...hold.fullScreen,
              start: "not_required",
              base: "not_required",
              put: (v) => hold.fullScreen.put(v === "required"),
              saved: (v) => hold.fullScreen.saved(v === "required"),
            }}
            onChange={(v) => set("fullScreen", v === "required")}
            disabled={archived}
            tag={tag("fullScreen")}
            testId="full-screen"
          />
        </div>
      </Card>

      <Card title="How practice works">
        <ul className="list-disc space-y-1 px-10 py-4 text-sm text-slate-600" data-testid="how-practice-works">
          <li>Unlimited rounds: students keep practicing until they&rsquo;re proficient in every skill.</li>
          <li>Instant feedback after each answer, with the explanation.</li>
          <li>New questions each round, drawn from each skill&rsquo;s active questions.</li>
          <li>10 questions per round (fixed for now).</li>
        </ul>
      </Card>
    </div>
  );
}

function DefaultsBar({
  courseId,
  reviewId,
  defaults,
  different,
  disabled,
  hold,
  onReset,
}: {
  courseId: string;
  reviewId: string;
  defaults: PracticeDefaults;
  different: number;
  disabled: boolean;
  /** Puts the fields on this page back to the defaults (they aren't remounted). */
  onReset: () => void;
  /** On open work: puts the defaults with the changes that wait. */
  hold?: () => void;
}) {
  const router = useRouter();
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
          <span className="w-full text-slate-600 sm:w-auto">Put {different === 1 ? "it" : `all ${different}`} back to your course defaults?</span>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={pending} aria-busy={pending}
            onClick={async () => {
              if (hold) {
                hold();
                setAsking(false);
                return onReset();
              }
              setPending(true);
              const a = await reach(savePracticeSettings(courseId, reviewId, {
                calculator: defaults.calculator,
                reference_sheet_ids: defaults.sheets,
                full_screen: defaults.fullScreen,
              }));
              const b = a.error ? a : await reach(savePracticeCategory(courseId, reviewId, defaults.categoryId));
              setPending(false);
              if (b.error) return setError(b.error);
              setAsking(false);
              setError(null);
              onReset();
              toast({ message: "Back to your course defaults." });
              router.refresh();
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

function InstructionsField({ courseId, reviewId, initial, files, disabled }: { courseId: string; reviewId: string; initial: string; files: FileMap; disabled: boolean }) {
  const uploads = useFileUploads(files);
  const hold = useHold(instructionsSpec(initial));
  const [start] = useState(hold.start);
  const save = useAutosave(useCarefulSave("practice", courseId, reviewId, initial), { delay: 1000, hold });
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
