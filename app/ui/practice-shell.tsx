"use client";

import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { BuilderShell } from "@/app/ui/builder-shell";
import { primaryButtonClass } from "@/app/ui/form-styles";
import type { TabStatus } from "@/lib/assessment-page";
import { savePracticeSettings } from "@/lib/practice-page-actions";
import { practiceStatusTag, practiceTabLabel, practiceTabOrder, type PracticeTab } from "@/lib/practice-page";

// The practice page's frame (docs/one-page-builder-design.md §12): the shared
// builder frame (app/ui/builder-shell.tsx) with Skills · Settings · Periods &
// dates (Periods & progress first once assigned), "Try it as a student", and
// once assigned, Progress in the header's primary slot. It also shares the
// gradebook category between the tabs as the teacher changes it: Due is
// required on Periods & dates only when the practice is graded (§12.3).

const CategoryContext = createContext<{ categoryId: string | null; setCategoryId: (id: string | null) => void }>({
  categoryId: null,
  setCategoryId: () => {},
});
export function usePracticeCategory() {
  return useContext(CategoryContext);
}

export function PracticeShell({
  courseId,
  reviewId,
  breadcrumb,
  title,
  assigned,
  archived,
  previewHref,
  progressHref,
  categoryId,
  initialTab,
  notice,
  isNew,
  showTip,
  statuses,
  panels,
  more,
}: {
  courseId: string;
  reviewId: string;
  breadcrumb: React.ReactNode;
  title: string;
  assigned: number;
  archived: boolean;
  /** Only the Test student has started it (OnlyTestStudent). */
  notice?: React.ReactNode;
  previewHref: string | null;
  /** Once assigned: the class's progress page for this practice (null: none to show). */
  progressHref: string | null;
  categoryId: string | null;
  initialTab: PracticeTab;
  isNew: boolean;
  showTip: boolean;
  statuses: Record<PracticeTab, TabStatus>;
  panels: Record<PracticeTab, React.ReactNode>;
  more: React.ReactNode;
}) {
  const tabs = practiceTabOrder(assigned > 0);
  // The server's value until the Settings tab changes it (a reload starts again from the server's).
  const [category, setCategory] = useState<{ from: string | null; value: string | null }>({ from: categoryId, value: categoryId });
  const current = category.from === categoryId ? category.value : categoryId;
  return (
    <CategoryContext.Provider value={{ categoryId: current, setCategoryId: (value) => setCategory({ from: categoryId, value }) }}>
      <BuilderShell
        notice={notice}
        kind="practice"
        breadcrumb={breadcrumb}
        title={title}
        saveTitle={(t) => savePracticeSettings(courseId, reviewId, { title: t })}
        assigned={assigned}
        statusText={practiceStatusTag(assigned)}
        archived={archived}
        preview={{ href: previewHref, label: "Try it as a student", missing: "Add a skill to try it" }}
        tabs={tabs}
        labels={Object.fromEntries(tabs.map((t) => [t, practiceTabLabel(t, assigned > 0)]))}
        initialTab={initialTab}
        isNew={isNew}
        showTip={showTip}
        statuses={statuses}
        panels={panels}
        more={more}
        primary={
          progressHref ? (
            <Link href={progressHref} className={primaryButtonClass} data-testid="header-progress">
              Progress
            </Link>
          ) : null
        }
      />
    </CategoryContext.Provider>
  );
}
