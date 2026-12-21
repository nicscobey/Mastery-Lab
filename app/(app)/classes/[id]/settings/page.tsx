import type { Metadata } from "next";
import { unitView } from "@/lib/unit-weeks";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { ClassSettings } from "@/app/ui/class-settings";
import { StarExtraCredit } from "@/app/ui/star-extra-credit";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { getGameSettings } from "@/lib/game-data";
import { getStarExtraCredit } from "@/lib/star-extra-credit-data";
import { getGradebookSettings, getLatePolicy } from "@/lib/gradebook-data";
import { SHEETS } from "@/lib/reference-sheets/registry";
import { getCompletedTutorials } from "@/lib/tutorials";
import { StorageMeter } from "@/app/ui/storage-meter";
import { getMyStorage } from "@/lib/content-files-data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Class settings",
};

// Class settings (docs/one-page-builder-design.md §9): gradebook categories, the
// late and missing work policy (§8.1) and course defaults, saved as the teacher edits, with links to the class's other
// settings (periods, the school calendar).
export default function ClassSettingsPage({ params }: PageProps<"/classes/[id]/settings">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>{params.then(({ id }) => <Settings courseId={id} />)}</Suspense>
    </main>
  );
}

async function Settings({ courseId }: { courseId: string }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  if (!content) notFound();
  const [settings, latePolicy, game, tutorials, storage, unitViewRow, extraCredit] = await Promise.all([
    getGradebookSettings(courseId),
    getLatePolicy(courseId),
    getGameSettings(courseId),
    getCompletedTutorials(),
    createClient().then((supabase) => getMyStorage(supabase)),
    createClient().then((supabase) => supabase.from("courses").select("student_unit_view").eq("id", courseId).maybeSingle()),
    getStarExtraCredit(courseId),
  ]);
  return (
    <div className="space-y-6">
      <ClassHeader content={content} tab="settings" />
      <ClassSettings
        courseId={courseId}
        settings={settings}
        sheets={SHEETS.map((s) => ({ id: s.id, title: s.title }))}
        showTip={!tutorials.has("autosave_tip")}
        latePolicy={latePolicy}
        game={game}
        unitView={unitView(unitViewRow.data?.student_unit_view)}
      />
      <StarExtraCredit
        courseId={courseId}
        initial={extraCredit}
        units={content.units.map((u) => ({ id: u.id, title: u.title }))}
        practices={content.activities
          .filter((a) => a.status === "published" && !a.archived)
          .map((a) => ({ id: a.reviewId, title: a.title }))}
        categories={settings.categories.map((c) => ({ id: c.id, title: c.name, name: c.name }))}
      />
      <StorageMeter storage={storage} />
    </div>
  );
}
