import "server-only";
import { io } from "next/cache";
import { getSharedClasses } from "@/lib/class-staff-data";
import { getLibraryItem } from "@/lib/library/items";
import type { LibraryClass } from "@/lib/library/place";
import { readCheckContent, readPracticeContent, type PracticeContent, type PracticeQuestion } from "@/lib/library/practice-content";
import { toSlides, type Slide, type SlideRow } from "@/lib/made-notes";
import { pickedFor } from "@/lib/library/tests";
import { getOwnCourses } from "@/lib/own-courses";
import { formatSchoolYear, schoolYearFor } from "@/lib/school-year";
import { allRows } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

type Placed = { course_id: string; unit_id: string | null };
/** One row or a list of them, as the link between the tables allows. */
const some = <T,>(x: unknown) => (Array.isArray(x) ? x : x ? [x] : []) as T[];

/**
 * The classes the signed-in teacher can add library things to, with their
 * units and what's already there: their own and the ones they co-teach, open,
 * this school year's or next's. A class they only help in isn't one: helpers
 * don't add work. Read as the teacher, so row security has the last word.
 */
export async function getLibraryClasses(userId: string): Promise<LibraryClass[]> {
  await io();
  const supabase = await createClient();
  const [own, shared, handed] = await Promise.all([
    getOwnCourses(userId),
    getSharedClasses(),
    supabase.from("class_staff").select("course_id").eq("role", "main").is("ended_at", null),
  ]);
  if (own.data === null || handed.error) throw new Error("Could not load your classes.");
  const now = schoolYearFor(new Date());
  const passedOn = new Set(handed.data.map((h) => h.course_id as string));
  const classes = [
    // A class handed over to another teacher comes back with the shared ones, if at all.
    ...own.data.filter((c) => !c.archived_at && !c.closed_at && !passedOn.has(c.id)).map((c) => ({ id: c.id, name: c.name, subject: c.subject, year: c.school_year })),
    ...shared.filter((c) => !c.archived && !c.closedAt && c.role !== "helper").map((c) => ({ id: c.id, name: c.name, subject: c.subject, year: c.schoolYear })),
  ].filter((c) => c.year >= now);
  if (classes.length === 0) return [];

  const ids = classes.map((c) => c.id);
  const [courses, units, labs, notes, practice, checks, picked, drafts] = await Promise.all([
    supabase.from("courses").select("id, current_unit_id").in("id", ids),
    supabase.from("units").select("id, course_id, title").in("course_id", ids).order("position"),
    supabase.from("activities").select("id, course_id, unit_id, lab_id").in("course_id", ids).eq("kind", "lab").is("archived_at", null).order("position"),
    supabase.from("activities").select("course_id, unit_id, note_id, unit_notes!inner(library_id)").in("course_id", ids).eq("kind", "notes").is("archived_at", null).not("unit_notes.library_id", "is", null).order("position"),
    supabase.from("activities").select("course_id, unit_id, review_id, reviews!inner(library_id)").in("course_id", ids).eq("kind", "practice").is("archived_at", null).not("reviews.library_id", "is", null).is("reviews.archived_at", null).order("position"),
    supabase.from("activities").select("course_id, unit_id, assessment_id, assessments!inner(library_id)").in("course_id", ids).eq("kind", "test").is("archived_at", null).not("assessments.library_id", "is", null).is("assessments.archived_at", null).order("position"),
    // A library test is where its questions are: it can have gone into a draft of the teacher's own.
    allRows(() =>
      supabase
        .from("questions")
        .select("id, library_key, assessment_items!inner(assessments!inner(id, archived_at, activities!inner(course_id, unit_id, archived_at)))")
        .not("library_key", "is", null)
        .in("assessment_items.assessments.activities.course_id", ids)
        .is("assessment_items.assessments.archived_at", null)
        .is("assessment_items.assessments.activities.archived_at", null)
        .order("id"),
    ),
    supabase
      .from("assessments")
      .select("id, title, activities!inner(course_id, unit_id, archived_at), assessment_items(draw_count), assessment_assignments(id)")
      .in("activities.course_id", ids)
      .is("activities.archived_at", null)
      .is("archived_at", null)
      .is("library_id", null)
      .is("assessment_assignments", null)
      .order("created_at", { ascending: false }),
  ]);
  if (courses.error || units.error || labs.error || notes.error || practice.error || checks.error || picked.error || drafts.error) throw new Error("Could not load your classes.");
  const current = new Map(courses.data.map((c) => [c.id as string, c.current_unit_id as string | null]));
  const tests = new Map<string, { courseId: string; itemId: string; activityId: string; unitId: string | null }>();
  for (const q of picked.data ?? []) {
    const itemId = pickedFor(q.library_key as string)?.testId;
    for (const t of some<{ assessments: unknown }>(q.assessment_items).flatMap((i) => some<{ id: string; activities: unknown }>(i.assessments)))
      for (const a of some<Placed>(t.activities)) if (itemId) tests.set(`${itemId} ${t.id}`, { courseId: a.course_id, itemId, activityId: t.id, unitId: a.unit_id });
  }
  return classes
    .sort((a, b) => a.year.localeCompare(b.year) || a.name.localeCompare(b.name))
    .map((c) => ({
      id: c.id,
      // The same class comes back every year, so another year's says which.
      name: c.year === now ? c.name : `${c.name}, ${formatSchoolYear(c.year)}`,
      subject: c.subject,
      units: units.data.filter((u) => u.course_id === c.id).map((u) => ({ id: u.id as string, title: u.title as string })),
      currentUnitId: current.get(c.id) ?? null,
      drafts: drafts.data.flatMap((t) =>
        some<Placed>(t.activities)
          .filter((a) => a.course_id === c.id)
          .map((a) => ({ id: t.id as string, title: t.title as string, unitId: a.unit_id, questions: t.assessment_items.reduce((n, i) => n + ((i.draw_count as number | null) ?? 1), 0) })),
      ),
      has: [
        ...labs.data.map((l) => ({ courseId: l.course_id, itemId: l.lab_id as string, activityId: l.id as string, unitId: l.unit_id as string | null })),
        ...notes.data.map((n) => ({ courseId: n.course_id, itemId: (n.unit_notes as unknown as { library_id: string }).library_id, activityId: n.note_id as string, unitId: n.unit_id as string | null })),
        ...practice.data.map((p) => ({ courseId: p.course_id, itemId: (p.reviews as unknown as { library_id: string }).library_id, activityId: p.review_id as string, unitId: p.unit_id as string | null })),
        ...checks.data.map((k) => ({ courseId: k.course_id, itemId: (k.assessments as unknown as { library_id: string }).library_id, activityId: k.assessment_id as string, unitId: k.unit_id as string | null })),
        ...tests.values(),
      ].filter((h) => h.courseId === c.id && getLibraryItem(h.itemId)).map(({ itemId, activityId, unitId }) => ({ itemId, activityId, unitId })),
    }));
}

/** A practice's questions with their answers, to look over before adding it. Null: not there yet. */
export async function getLibraryPractice(id: string): Promise<PracticeContent | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("library_practice_content", { p_practice_id: id });
  if (error) throw new Error("Could not load the questions.");
  return readPracticeContent(data);
}

/** The slides of notes, to look over before adding them. Null: not there yet. */
export async function getLibraryNotes(id: string): Promise<Slide[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("library_notes_content", { p_notes_id: id });
  if (error) throw new Error("Could not load the slides.");
  const slides = (data as { slides?: Omit<SlideRow, "id" | "position">[] } | null)?.slides;
  return Array.isArray(slides) ? toSlides(slides.map((s, i) => ({ ...s, id: `slide-${i + 1}`, position: i + 1 }))) : null;
}

/** The same for a check. */
export async function getLibraryCheck(id: string): Promise<PracticeQuestion[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("library_check_content", { p_check_id: id });
  if (error) throw new Error("Could not load the questions.");
  return readCheckContent(data);
}

export type TestAsks = { title: string; draw: number; of: number; example: string }[];

/** What a test asks, by skill, with a question like each one's. Its own questions aren't shown in the library. */
export async function getLibraryTest(id: string): Promise<TestAsks | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("library_test_content", { p_test_id: id });
  if (error) throw new Error("Could not load what it asks.");
  return (data as { skills: TestAsks } | null)?.skills ?? null;
}
