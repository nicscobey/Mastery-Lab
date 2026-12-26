import type { Metadata } from "next";
import { unitView } from "@/lib/unit-weeks";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { AfterCloseCard } from "@/app/ui/after-close";
import { ClassSettings } from "@/app/ui/class-settings";
import { StarExtraCredit } from "@/app/ui/star-extra-credit";
import { ClassTeachers } from "@/app/ui/class-teachers";
import { Message } from "@/app/ui/message";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassTeachers } from "@/lib/class-staff-data";
import { getFixedChoices } from "@/lib/schools-data";
import { otherTeachers } from "@/lib/rubric-data";
import { getClassFrame, getPublishedPractice } from "@/lib/class-content";
import { toCourseGradeView } from "@/lib/grade-view";
import { getGameSettings } from "@/lib/game-data";
import { getStarExtraCredit } from "@/lib/star-extra-credit-data";
import { getGradebookSettings, getLatePolicy } from "@/lib/gradebook-data";
import { countGradeChanges } from "@/lib/drop-data";
import { getCourseGrading } from "@/lib/letters-data";
import { SHEETS } from "@/lib/reference-sheets/registry";
import { createClient } from "@/lib/supabase/server";
import { getCompletedTutorials } from "@/lib/tutorials";
import { StorageMeter } from "@/app/ui/storage-meter";
import { getMyFileCleanups, getMyStorage } from "@/lib/content-files-data";
import { cleanFileTypes, FIRST_FILE_TYPES, type Sharpness } from "@/lib/hand-in/settings";

export const metadata: Metadata = {
  title: "Class settings",
};

// Class settings (docs/one-page-builder-design.md §9): gradebook categories, the
// late and missing work policy (§8.1) and course defaults, saved as the teacher edits, with links to the class's other
// settings (periods, the school calendar).
export default function ClassSettingsPage({ params }: PageProps<"/classes/[id]/settings">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>{params.then(({ id }) => <Settings courseId={id} />)}</Suspense>
    </main>
  );
}

async function Settings({ courseId }: { courseId: string }) {
  const { teacherId, access } = await requireClassTeacher(courseId, "edit");
  const content = await getClassFrame(teacherId, courseId);
  if (!content) notFound();
  const supabase = await createClient();
  const [teachers, people, fixed] = await Promise.all([getClassTeachers(courseId), access.isMain ? otherTeachers(supabase) : null, getFixedChoices(courseId)]);
  const teachersPanel = (
    <ClassTeachers
      courseId={courseId}
      teachers={teachers}
      periods={content.periods.filter((p) => !p.archived).map(({ id, label }) => ({ id, label }))}
      people={people && people.filter((p) => !teachers.some((t) => t.teacherId === p.id && !t.ended))}
    />
  );
  if (content.course.closedAt) {
    const { data, error } = await supabase.from("courses").select("show_questions_after_close").eq("id", courseId).maybeSingle();
    if (error || !data) throw new Error("Could not load this class's settings.");
    return (
      <div className="space-y-6">
        <ClassHeader content={content} tab="settings" />
        {access.canChangeSettings && <AfterCloseCard courseId={courseId} show={data.show_questions_after_close === true} closed fixed={fixed.after_close} />}
        <p className="text-sm">The class’s other settings are put away with it. They come along when you copy the whole class.</p>
        {teachersPanel}
      </div>
    );
  }
  // A co-teacher of only some periods: the settings are every period's.
  if (!access.canChangeSettings) {
    return (
      <div className="space-y-6">
        <ClassHeader content={content} tab="settings" />
        {teachersPanel}
        <Message kind="info">{access.main} looks after this class&rsquo;s settings, because they count for every period.</Message>
      </div>
    );
  }
  const [settings, latePolicy, game, tutorials, storage, unitViewRow, extraCredit, photo, cleanups, letters, practices] = await Promise.all([
    getGradebookSettings(courseId),
    getLatePolicy(courseId),
    getGameSettings(courseId),
    getCompletedTutorials(),
    getMyStorage(supabase),
    supabase.from("courses").select("student_unit_view, student_unit_view_switch, grade_view, show_score_comparison, show_questions_after_close").eq("id", courseId).maybeSingle(),
    getStarExtraCredit(courseId),
    supabase.from("courses").select("photo_sharpness, hand_in_file_types, answer_feedback").eq("id", courseId).maybeSingle(),
    getMyFileCleanups(supabase),
    getCourseGrading(courseId),
    getPublishedPractice(courseId),
  ]);
  if (photo.error || unitViewRow.error) throw new Error("Could not load this class's settings.");
  const waiting = settings.categories.filter((c) => c.dropDraft !== null);
  const newWeights = settings.categories.filter((c) => c.weightDraft !== null);
  const [dropChanges, weightChanges] = await Promise.all([
    waiting.length === 0 ? 0 : countGradeChanges(courseId, { drops: Object.fromEntries(waiting.map((c) => [c.id, c.dropDraft!])) }),
    newWeights.length === 0 && settings.weightedDraft === null
      ? 0
      : countGradeChanges(courseId, {
          weights: Object.fromEntries(newWeights.map((c) => [c.id, c.weightDraft!])),
          weighted: settings.weightedDraft ?? settings.weighted,
        }),
  ]);
  return (
    <div className="space-y-6">
      <ClassHeader content={content} tab="settings" />
      {teachersPanel}
      <ClassSettings
        courseId={courseId}
        fixed={fixed}
        settings={settings}
        dropChanges={dropChanges}
        weightChanges={weightChanges}
        sheets={SHEETS.map((s) => ({ id: s.id, title: s.title }))}
        showTip={!tutorials.has("autosave_tip")}
        latePolicy={latePolicy}
        game={game}
        letters={letters}
        comparison={unitViewRow.data?.show_score_comparison !== false}
        gradeView={toCourseGradeView(unitViewRow.data?.grade_view)}
        unitView={unitView(unitViewRow.data?.student_unit_view)}
        unitViewSwitch={unitViewRow.data?.student_unit_view_switch === true}
        answerFeedback={photo.data?.answer_feedback === true}
        fileTypes={cleanFileTypes(photo.data?.hand_in_file_types) ?? FIRST_FILE_TYPES}
        photoCheck={((photo.data?.photo_sharpness as Sharpness | undefined) ?? "normal") as Sharpness}
      />
      <AfterCloseCard courseId={courseId} show={unitViewRow.data?.show_questions_after_close === true} fixed={fixed.after_close} />
      <StarExtraCredit
        courseId={courseId}
        initial={extraCredit}
        units={content.units.map((u) => ({ id: u.id, title: u.title }))}
        practices={practices}
        categories={settings.categories.map((c) => ({ id: c.id, title: c.name, name: c.name }))}
      />
      <StorageMeter storage={storage} cleanups={cleanups} />
    </div>
  );
}
