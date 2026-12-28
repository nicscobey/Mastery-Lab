"use client";

import Link from "next/link";
import { BuilderShell, useGoToTab } from "@/app/ui/builder-shell";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { saveAssessmentSettings } from "@/lib/assessment-actions";
import { statusTag, tabLabel, tabOrder, type AssessmentTab, type HeaderPrimary, type TabStatus } from "@/lib/assessment-page";
import { classPath, testLivePath } from "@/lib/paths";

export { GoToTab, useGoToTab, useLiveSettings, useSetTabStatus, type LiveSettings } from "@/app/ui/builder-shell";

// The assessment page's frame (docs/one-page-builder-design.md §3): the shared
// builder frame (app/ui/builder-shell.tsx) with Questions · Settings ·
// Periods & dates, "Preview as student", and once assigned the most urgent
// thing in the header (§6): "Live now in Period 3" or "Needs attention · N".

export function AssessmentShell({
  courseId,
  testId,
  breadcrumb,
  title,
  assigned,
  archived,
  locked,
  previewHref,
  initialTab,
  notice,
  isNew,
  showTip,
  statuses,
  panels,
  above,
  more,
  primary,
  assignOff,
}: {
  courseId: string;
  testId: string;
  breadcrumb: React.ReactNode;
  title: string;
  /** Periods it's assigned to (archived ones included). */
  assigned: number;
  archived: boolean;
  /** A student has started: the questions and how the paper is built are fixed. */
  locked: boolean;
  /** Only the Test student has started it (OnlyTestStudent). */
  notice?: React.ReactNode;
  previewHref: string | null;
  initialTab: AssessmentTab;
  isNew: boolean;
  showTip: boolean;
  statuses: Record<AssessmentTab, TabStatus>;
  panels: Record<AssessmentTab, React.ReactNode>;
  above?: Partial<Record<AssessmentTab, React.ReactNode>>;
  /** Archive / Remove from class, or the More menu. */
  more: React.ReactNode;
  /** Once assigned: the header's primary slot (null: nothing urgent). A draft always shows Assign…. */
  primary?: HeaderPrimary;
  /** Why Assign… is off, on a draft. */
  assignOff?: string;
}) {
  const tabs = tabOrder(assigned > 0);
  const slot = primary ?? null;
  return (
    <BuilderShell
      notice={notice}
      kind="assessment"
      breadcrumb={breadcrumb}
      title={title}
      saveTitle={(t) => saveAssessmentSettings(courseId, testId, { title: t })}
      assigned={assigned}
      statusText={statusTag(assigned)}
      archived={archived}
      note={
        locked && !notice && (
          <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700" data-testid="locked-note">
            Locked: students have started. The questions, time limit and shuffles can&rsquo;t change; dates and score
            release still can.
          </p>
        )
      }
      preview={{ href: previewHref, label: "Preview as student", missing: "Add a question to preview it" }}
      tabs={tabs}
      labels={Object.fromEntries(tabs.map((t) => [t, tabLabel(t, assigned > 0)]))}
      initialTab={initialTab}
      isNew={isNew}
      showTip={showTip}
      statuses={statuses}
      panels={panels}
      above={above}
      more={more}
      assignOff={assignOff}
      primary={
        slot?.kind === "live" ? (
          <Link
            href={testLivePath(courseId, testId, slot.periodId)}
            className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
            data-testid="header-live"
          >
            <span aria-hidden className="h-2 w-2 rounded-full bg-white" />
            {slot.label}
          </Link>
        ) : slot?.kind === "attention" ? (
          <Link href={`${classPath(courseId)}#needs-attention`} className={primaryButtonClass} data-testid="header-attention">
            {slot.label}
          </Link>
        ) : slot?.kind === "assign" ? (
          <AssignButton />
        ) : null
      }
    />
  );
}

/** Once assigned with periods left and nothing urgent: Assign… (to more periods). */
function AssignButton() {
  const go = useGoToTab();
  return (
    <button type="button" className={primaryButtonClass} onClick={() => go("periods")} data-testid="header-assign">
      Assign…
    </button>
  );
}
