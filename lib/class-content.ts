import { GRADED_TYPES } from "@/lib/graded-answers";
import { io } from "next/cache";
import { getClassAccess, type ClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { isNoteKind } from "@/lib/unit-notes";
import { createClient } from "@/lib/supabase/server";

// Read-only queries for a class (a `courses` row), its units, practice and
// skills (docs/navigation-redesign-tech.md, phase 2). Every query runs as the
// signed-in teacher, so RLS returns only their own rows. Call after
// requireTeacher(), inside a <Suspense> boundary.

export type ClassPeriod = { id: string; label: string; archived: boolean; activeStudents: number };
export type ClassUnit = {
  id: string;
  title: string;
  position: number;
  /** Hidden from students (U1). Optional: other loaders don't read it. */
  hidden?: boolean;
  /** Shown to students from this time (U1); null: now. */
  showsAt?: string | null;
  /** The unit's overview (U2), Full level rich text; "" if none. Optional: other loaders don't read it. */
  overviewHtml?: string;
};

/** A practice (a `reviews` row) placed in this class. */
export type ClassActivity = {
  activityId: string;
  reviewId: string;
  title: string;
  status: "draft" | "published";
  archived: boolean;
  unitId: string | null;
  position: number;
  skillCount: number;
  /** Its skills, for "can't show yet" (U1). */
  skillIds: string[];
  /** One per period it's assigned to. */
  assignments: { id: string; periodId: string; opensAt: string; dueAt: string | null; archived: boolean }[];
};

/** A lab from the catalog placed in this class (an `activities` row of kind lab). */
export type ClassLab = {
  activityId: string;
  labId: string;
  archived: boolean;
  unitId: string | null;
  position: number;
  /** Someone has an attempt on it: Remove gives way to Archive (decision 10). */
  started: boolean;
  /** One per period it's assigned to. */
  assignments: { id: string; periodId: string; opensAt: string; dueAt: string | null; graded: boolean; completion: boolean; archived: boolean }[];
};

/** A test (quiz or test) placed in this class (an `activities` row of kind test). */
export type ClassTest = {
  activityId: string;
  testId: string;
  title: string;
  kind: "quiz" | "test";
  status: "draft" | "published";
  archived: boolean;
  unitId: string | null;
  position: number;
  timeLimitMinutes: number;
  /** Questions and random blocks on it (none: it can't be shown yet). */
  itemCount: number;
  /** One per period it's assigned to. */
  assignments: { id: string; periodId: string; opensAt: string; closesAt: string | null; archived: boolean; graded: boolean }[];
};

/** A resource in this class (an `activities` row of kind resource; docs/resources-design.md §4). */
export type ClassResource = {
  activityId: string;
  resourceId: string;
  title: string;
  /** Shown to students (false: a draft). */
  visible: boolean;
  unitId: string | null;
  position: number;
  /** Its words, for "Search this class". */
  text: string;
  /** The items it shows beside (activity ids). */
  linkedTo: string[];
  /** Pinned to the top of the class page (R4): when; null if not. */
  pinnedAt: string | null;
};

/** A heading, text, link or file in a unit's list (U2, U3: `activities` rows with a `unit_notes` row). */
export type ClassNote = {
  activityId: string;
  noteId: string;
  kind: "heading" | "text" | "link" | "file";
  /** A heading's, link's or file's title ("" for text). */
  title: string;
  /** A link's web address (U3); null otherwise. */
  url: string | null;
  /** A File item's stored file (U3): what it is and how big; null otherwise or if it can't be read. */
  file: { id: string; name: string; mime: string; bytes: number } | null;
  /** Text's words (Short level rich text; "" for a heading). */
  html: string;
  /** Text's words in plain text, for "Search this class". */
  text: string;
  startsOn: string | null;
  endsOn: string | null;
  visible: boolean;
  unitId: string | null;
  position: number;
};

/** A video placed in this class (an `activities` row of kind video; docs/unit-videos-design.md). */
export type ClassVideo = {
  activityId: string;
  videoId: string;
  title: string;
  source: "youtube" | "vimeo" | "file" | "drive" | "needed";
  durationSeconds: number | null;
  archived: boolean;
  unitId: string | null;
  position: number;
  /** One per period it's assigned to. */
  assignments: { id: string; periodId: string; opensAt: string; dueAt: string | null; archived: boolean }[];
  /** Questions on its timeline, and how many are graded (it counts toward the grade once one is). */
  questions: number;
  gradedQuestions: number;
};

/** A hand-in placed in this class (an `activities` row of kind handin; docs/hand-in-grader-calendar-design.md). */
export type ClassHandIn = {
  activityId: string;
  handInId: string;
  title: string;
  points: number;
  archived: boolean;
  unitId: string | null;
  position: number;
  /** One per period it's assigned to. */
  assignments: { id: string; periodId: string; opensAt: string; dueAt: string | null; closesAt: string | null; archived: boolean }[];
};

/** A skill in this class: its home class, or shared with it. */
export type ClassSkill = {
  id: string;
  title: string;
  code: string | null;
  description: string | null;
  archived: boolean;
  /** Its place in THIS class. */
  unitId: string | null;
  position: number;
  home: boolean;
  homeCourse: { id: string; name: string };
  /** The teacher's other classes that have it (home or shared), by name. */
  otherClasses: { id: string; name: string }[];
  /** Active questions practice can use (held questions left out). */
  activeQuestions: number;
  /** Active questions held out of practice for a test (phase 8). */
  heldQuestions: number;
  /** When it, or a question in it, last changed. */
  changedAt: string;
};

export type OtherClass = { id: string; name: string; schoolYear: string; archived: boolean };

export type ClassContent = {
  course: {
    id: string;
    name: string;
    subject: string;
    schoolYear: string;
    archived: boolean;
    /** When its school year was closed (docs/school-years-design.md §7): it opens, and nothing in it changes. */
    closedAt: string | null;
    currentUnitId: string | null;
  };
  periods: ClassPeriod[];
  units: ClassUnit[];
  activities: ClassActivity[];
  /** Labs, in the same per-unit order as practice (positions are shared). */
  labs: ClassLab[];
  /** Tests, in the same per-unit order as practice and labs. */
  tests: ClassTest[];
  /** Videos, in the same per-unit order as the other items. */
  videos: ClassVideo[];
  /** Resources, in the same per-unit order as the other items. */
  resources: ClassResource[];
  /** Headings and text (U2), in the same per-unit order as the other items. */
  notes: ClassNote[];
  /** Hand-ins, in the same per-unit order as the other items. */
  handIns: ClassHandIn[];
  skills: ClassSkill[];
  /** By activity: when it last changed, and whether a teacher marked it as not finished (Materials). */
  marks: Record<string, { changedAt: string; notFinished: boolean }>;
  /** The teacher's other classes (for Share and Copy). */
  otherClasses: OtherClass[];
};

/** The top of a class's pages, and which class it is: no items or skills. */
export type ClassFrame = Pick<ClassContent, "course" | "periods" | "units">;

/** The class's frame and what can be assigned: no skills, resources, headings or text. */
export type ClassWork = Omit<ClassContent, "skills" | "resources" | "notes" | "otherClasses">;

/** What an id names, for a teacher: a class they teach or help with, or one of its periods (with its class). */
export async function findTeacherClass(id: string): Promise<{ kind: "course"; access: ClassAccess } | { kind: "period"; courseId: string } | null> {
  if (!isUuid(id)) return null;
  await io();
  const access = await getClassAccess(id);
  if (access) return { kind: "course", access };
  const period = await (await createClient()).from("classes").select("course_id").eq("id", id).maybeSingle();
  if (period.error) throw new Error("Could not load this class.");
  // A teacher can also be a student in someone else's class: only a class they teach counts.
  return period.data && (await getClassAccess(period.data.course_id)) ? { kind: "period", courseId: period.data.course_id } : null;
}

type Db = Awaited<ReturnType<typeof createClient>>;

/** The frame's three queries: the teacher's classes, this one's periods, and its units. */
const frameQueries = (supabase: Db, teacherId: string, courseId: string) =>
  [
    supabase.from("courses").select("id, name, subject, school_year, archived_at, closed_at, current_unit_id").eq("teacher_id", teacherId),
    supabase
      .from("class_progress_summary")
      .select("class_id, name, section, archived, active_students")
      .eq("course_id", courseId)
      .eq("teacher_id", teacherId),
    supabase.from("units").select("id, title, position, hidden, shows_at, overview_html").eq("course_id", courseId).order("position"),
  ] as const;

type FrameRows = {
  course: { id: string; name: string; subject: string; school_year: string; archived_at: string | null; closed_at: string | null; current_unit_id: string | null };
  periods: { class_id: string; name: string; section: string | null; archived: boolean; active_students: number | string }[];
  units: { id: string; title: string; position: number; hidden: boolean; shows_at: string | null; overview_html: string | null }[];
};

const toFrame = ({ course, periods, units }: FrameRows): ClassFrame => ({
  course: {
    id: course.id,
    name: course.name,
    subject: course.subject,
    schoolYear: course.school_year,
    archived: course.archived_at !== null,
    closedAt: course.closed_at,
    currentUnitId: course.current_unit_id,
  },
  periods: periods
    .map((p) => ({
      id: p.class_id,
      label: p.section?.trim() || p.name,
      archived: p.archived,
      activeStudents: Number(p.active_students),
    }))
    .sort((x, y) => Number(x.archived) - Number(y.archived) || x.label.localeCompare(y.label, undefined, { numeric: true })),
  units: units.map((u) => ({
    id: u.id,
    title: u.title,
    position: u.position,
    hidden: Boolean(u.hidden),
    showsAt: u.shows_at ?? null,
    overviewHtml: String(u.overview_html ?? ""),
  })),
});

/** Only the class, its periods and its units (Students, Syllabus, Settings), or null if it isn't the teacher's class. */
export async function getClassFrame(teacherId: string, courseId: string): Promise<ClassFrame | null> {
  if (!isUuid(courseId)) return null;
  await io();
  const [courses, periods, units] = await Promise.all(frameQueries(await createClient(), teacherId, courseId));
  if (courses.error || periods.error || units.error) throw new Error("Could not load this class.");
  const course = (courses.data ?? []).find((c) => c.id === courseId);
  return course ? toFrame({ course, periods: periods.data ?? [], units: units.data ?? [] }) : null;
}

/** The unarchived skills in one unit of a class, its own and shared in, in the Units tab's order. */
export async function getUnitSkills(teacherId: string, courseId: string, unitId: string): Promise<{ id: string; title: string }[]> {
  await io();
  const supabase = await createClient();
  const [home, places] = await Promise.all([
    allRows(() =>
      supabase
        .from("learning_objectives")
        .select("id, title, position")
        .eq("course_id", courseId)
        .eq("teacher_id", teacherId)
        .eq("unit_id", unitId)
        .is("archived_at", null)
        .order("id"),
    ),
    allRows(() =>
      supabase.from("course_shared_skills").select("objective_id, position").eq("course_id", courseId).eq("unit_id", unitId).order("objective_id"),
    ),
  ]);
  if (home.error || places.error) throw new Error("Could not load this class.");
  const positionOf = new Map((places.data ?? []).map((p) => [p.objective_id as string, p.position as number]));
  const shared = await rowsFor(positionOf.keys(), (ids) =>
    supabase.from("learning_objectives").select("id, title").in("id", ids).is("archived_at", null).order("id"),
  );
  if (shared.error) throw new Error("Could not load this class.");
  return [
    ...(home.data ?? []).map((s) => ({ id: s.id as string, title: s.title as string, position: s.position as number })),
    ...(shared.data ?? []).map((s) => ({ id: s.id as string, title: s.title as string, position: positionOf.get(s.id as string)! })),
  ]
    .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title))
    .map(({ id, title }) => ({ id, title }));
}

/** The class's published, unarchived practice, by name, in the Units tab's order (Settings). */
export async function getPublishedPractice(courseId: string): Promise<{ id: string; title: string }[]> {
  await io();
  const supabase = await createClient();
  const placed = await allRows(() =>
    supabase.from("activities").select("id, review_id").eq("course_id", courseId).eq("kind", "practice").order("position").order("id"),
  );
  if (placed.error) throw new Error("Could not load this class.");
  const ids = (placed.data ?? []).map((a) => a.review_id as string);
  const reviews = await rowsFor(ids, (some) =>
    supabase.from("reviews").select("id, title").in("id", some).eq("status", "published").is("archived_at", null).order("id"),
  );
  if (reviews.error) throw new Error("Could not load this class.");
  const titleOf = new Map((reviews.data ?? []).map((r) => [r.id as string, r.title as string]));
  return ids.filter((id) => titleOf.has(id)).map((id) => ({ id, title: titleOf.get(id)! }));
}

/** The class's pinned resources, first pinned first (Overview). */
export async function getPinnedResources(courseId: string): Promise<{ id: string; title: string; visible: boolean }[]> {
  await io();
  const supabase = await createClient();
  const placed = await allRows(() =>
    supabase.from("activities").select("id, resource_id").eq("course_id", courseId).eq("kind", "resource").order("id"),
  );
  if (placed.error) throw new Error("Could not load this class.");
  const pinned = await rowsFor((placed.data ?? []).map((a) => a.resource_id as string), (ids) =>
    supabase.from("resources").select("id, title, visible, pinned_at").in("id", ids).not("pinned_at", "is", null).order("id"),
  );
  if (pinned.error) throw new Error("Could not load this class.");
  return (pinned.data ?? [])
    .sort((x, y) => String(x.pinned_at).localeCompare(String(y.pinned_at)))
    .map((r) => ({ id: r.id as string, title: r.title as string, visible: Boolean(r.visible) }));
}

/** Everything the Units tab needs, or null if it isn't the teacher's class. */
export const getClassContent = (teacherId: string, courseId: string): Promise<ClassContent | null> => load(teacherId, courseId, true);

/** What can be assigned, without skills, resources or text (Grades, Overview): far less to read in a big class. */
export const getClassWork = (teacherId: string, courseId: string): Promise<ClassWork | null> => load(teacherId, courseId, false);

const none = Promise.resolve({ data: [], error: null });

async function load(teacherId: string, courseId: string, everything: boolean): Promise<ClassContent | null> {
  if (!isUuid(courseId)) return null;
  await io();
  const supabase = await createClient();

  const [courses, periods, units, activities, homeSkills, sharedIn] = await Promise.all([
    ...frameQueries(supabase, teacherId, courseId),
    allRows(() =>
      supabase
        .from("activities")
        .select("id, kind, review_id, lab_id, assessment_id, video_id, hand_in_id, resource_id, note_id, unit_id, position, archived_at, changed_at, not_finished")
        .eq("course_id", courseId)
        .order("position")
        .order("id"),
    ),
    everything
      ? allRows(() =>
          supabase
            .from("learning_objectives")
            .select("id, title, code, description, archived_at, unit_id, position, course_id, changed_at")
            .eq("course_id", courseId)
            .eq("teacher_id", teacherId)
            .order("id"),
        )
      : none,
    everything
      ? allRows(() =>
          supabase.from("course_shared_skills").select("objective_id, unit_id, position").eq("course_id", courseId).order("objective_id"),
        )
      : none,
  ]);
  if (courses.error || periods.error || units.error || activities.error || homeSkills.error || sharedIn.error) {
    throw new Error("Could not load this class.");
  }
  const course = (courses.data ?? []).find((c) => c.id === courseId);
  if (!course) return null;
  const courseName = new Map((courses.data ?? []).map((c) => [c.id, c.name]));

  const reviewIds = (activities.data ?? []).filter((a) => a.kind === "practice").map((a) => a.review_id as string);
  const labActivityIds = (activities.data ?? []).filter((a) => a.kind === "lab").map((a) => a.id as string);
  const testIds = (activities.data ?? []).filter((a) => a.kind === "test").map((a) => a.assessment_id as string);
  const videoIds = (activities.data ?? []).filter((a) => a.kind === "video").map((a) => a.video_id as string);
  const resourceIds = (activities.data ?? []).filter((a) => everything && a.kind === "resource").map((a) => a.resource_id as string);
  const handInIds = (activities.data ?? []).filter((a) => a.kind === "handin").map((a) => a.hand_in_id as string);
  const sharedIds = (sharedIn.data ?? []).map((s) => s.objective_id);
  const homeIds = (homeSkills.data ?? []).map((s) => s.id);
  const skillIds = [...homeIds, ...sharedIds];

  const [reviews, reviewSkills, assignments, sharedSkills, shares, questions, labAssignments, tests, testAssignments, held, videos, videoAssignments, videoQuestions, resources, testItems, resourceLinks, handIns, handInAssignments] = await Promise.all([
    rowsFor(reviewIds, (ids) => supabase.from("reviews").select("id, title, status, archived_at").in("id", ids).order("id")),
    rowsFor(reviewIds, (ids) =>
      supabase.from("review_objectives").select("review_id, objective_id").in("review_id", ids).order("review_id").order("objective_id"),
    ),
    rowsFor(reviewIds, (ids) =>
      supabase.from("assignments").select("id, review_id, class_id, opens_at, due_at, archived_at").in("review_id", ids).order("id"),
    ),
    rowsFor(sharedIds, (ids) =>
      supabase.from("learning_objectives").select("id, title, code, description, archived_at, course_id, changed_at").in("id", ids).order("id"),
    ),
    rowsFor(skillIds, (ids) =>
      supabase
        .from("course_shared_skills")
        .select("course_id, objective_id")
        .in("objective_id", ids)
        .order("objective_id")
        .order("course_id"),
    ),
    rowsFor(skillIds, (ids) =>
      supabase.from("questions").select("id, objective_id").in("objective_id", ids).eq("status", "active").not("answer_type", "in", GRADED_TYPES).order("id"),
    ),
    rowsFor(labActivityIds, (ids) =>
      supabase
        .from("lab_assignments")
        .select("id, activity_id, class_id, opens_at, due_at, graded, completion, archived_at")
        .in("activity_id", ids)
        .order("id"),
    ),
    rowsFor(testIds, (ids) =>
      supabase.from("assessments").select("id, title, kind, status, time_limit_minutes, archived_at").in("id", ids).order("id"),
    ),
    rowsFor(testIds, (ids) =>
      supabase
        .from("assessment_assignments")
        .select("id, assessment_id, class_id, opens_at, closes_at, archived_at, graded")
        .in("assessment_id", ids)
        .order("id"),
    ),
    rowsFor(skillIds, (ids) =>
      supabase.from("held_questions").select("question_id").in("objective_id", ids).order("question_id").order("assessment_id"),
    ),
    rowsFor(videoIds, (ids) =>
      supabase.from("videos").select("id, title, source, duration_seconds, archived_at").in("id", ids).order("id"),
    ),
    rowsFor(videoIds, (ids) =>
      supabase
        .from("video_assignments")
        .select("id, video_id, class_id, opens_at, due_at, archived_at")
        .in("video_id", ids)
        .order("id"),
    ),
    rowsFor(videoIds, (ids) =>
      supabase.from("video_questions").select("id, video_id, kind, graded").in("video_id", ids).order("id"),
    ),
    rowsFor(resourceIds, (ids) => supabase.from("resources").select("id, title, visible, body_text, pinned_at").in("id", ids).order("id")),
    rowsFor(testIds, (ids) => supabase.from("assessment_items").select("id, assessment_id").in("assessment_id", ids).order("id")),
    rowsFor(resourceIds, (ids) =>
      supabase.from("resource_links").select("resource_id, activity_id, position").in("resource_id", ids).order("resource_id").order("position"),
    ),
    rowsFor(handInIds, (ids) => supabase.from("hand_ins").select("id, title, points, archived_at").in("id", ids).order("id")),
    rowsFor(handInIds, (ids) =>
      supabase
        .from("hand_in_assignments")
        .select("id, hand_in_id, class_id, opens_at, due_at, closes_at, archived_at")
        .in("hand_in_id", ids)
        .order("id"),
    ),
  ]);
  if (
    reviews.error ||
    reviewSkills.error ||
    assignments.error ||
    sharedSkills.error ||
    shares.error ||
    questions.error ||
    labAssignments.error ||
    tests.error ||
    testAssignments.error ||
    held.error ||
    videos.error ||
    videoAssignments.error ||
    videoQuestions.error ||
    resources.error ||
    testItems.error ||
    resourceLinks.error ||
    handIns.error ||
    handInAssignments.error
  ) {
    throw new Error("Could not load this class.");
  }
  const labAssignmentIds = (labAssignments.data ?? []).map((a) => a.id as string);
  const noteIds = (activities.data ?? []).filter((a) => everything && isNoteKind(a.kind as string)).map((a) => a.note_id as string);
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const [labAttempts, notes] = await Promise.all([
    rowsFor(labAssignmentIds, (ids) => everyone.from("lab_attempts").select("assignment_id").in("assignment_id", ids).order("id")),
    rowsFor(noteIds, (ids) =>
      supabase.from("unit_notes").select("id, kind, title, body_html, body_text, starts_on, ends_on, visible, url, file_id").in("id", ids).order("id"),
    ),
  ]);
  if (labAttempts.error || notes.error) throw new Error("Could not load this class.");
  const noteFor = new Map((notes.data ?? []).map((n) => [n.id as string, n]));
  // A File item's file (U3): its name, kind and size for the list.
  const noteFileIds = (notes.data ?? []).map((n) => n.file_id as string | null).filter((x): x is string => Boolean(x));
  const noteFiles = await rowsFor(noteFileIds, (ids) => supabase.from("content_files").select("id, name, mime, bytes").in("id", ids).order("id"));
  const fileFor = new Map((noteFiles.data ?? []).map((f) => [f.id as string, f]));
  const startedAssignments = new Set((labAttempts.data ?? []).map((a) => a.assignment_id as string));

  const reviewFor = new Map((reviews.data ?? []).map((r) => [r.id, r]));
  const testFor = new Map((tests.data ?? []).map((t) => [t.id as string, t]));
  const videoFor = new Map((videos.data ?? []).map((v) => [v.id as string, v]));
  const resourceFor = new Map((resources.data ?? []).map((r) => [r.id as string, r]));
  const handInFor = new Map((handIns.data ?? []).map((h) => [h.id as string, h]));
  const skillCount = countBy((reviewSkills.data ?? []).map((r) => r.review_id));
  const heldIds = new Set((held.data ?? []).map((h) => h.question_id as string));
  const activeCount = countBy((questions.data ?? []).filter((q) => !heldIds.has(q.id)).map((q) => q.objective_id));
  const heldCount = countBy((questions.data ?? []).filter((q) => heldIds.has(q.id)).map((q) => q.objective_id));
  const assignmentsFor = new Map<string, ClassActivity["assignments"]>();
  for (const a of assignments.data ?? []) {
    const list = assignmentsFor.get(a.review_id) ?? [];
    list.push({ id: a.id, periodId: a.class_id, opensAt: a.opens_at, dueAt: a.due_at, archived: a.archived_at !== null });
    assignmentsFor.set(a.review_id, list);
  }
  // Every class that has a skill: its home and the classes it's shared with.
  const classesWith = new Map<string, Set<string>>();
  const addClass = (skill: string, course: string) => {
    if (!classesWith.has(skill)) classesWith.set(skill, new Set());
    classesWith.get(skill)!.add(course);
  };
  for (const s of shares.data ?? []) addClass(s.objective_id, s.course_id);

  const toSkill = (
    s: { id: string; title: string; code: string | null; description: string | null; archived_at: string | null; course_id: string; changed_at: string },
    place: { unit_id: string | null; position: number },
    home: boolean,
  ): ClassSkill => {
    addClass(s.id, s.course_id);
    return {
      id: s.id,
      title: s.title,
      code: s.code,
      description: s.description,
      archived: s.archived_at !== null,
      unitId: place.unit_id,
      position: place.position,
      home,
      homeCourse: { id: s.course_id, name: courseName.get(s.course_id) ?? "Another class" },
      otherClasses: [],
      activeQuestions: activeCount.get(s.id) ?? 0,
      heldQuestions: heldCount.get(s.id) ?? 0,
      changedAt: s.changed_at,
    };
  };
  const sharedSkillFor = new Map((sharedSkills.data ?? []).map((s) => [s.id, s]));
  const skills = [
    ...(homeSkills.data ?? []).map((s) => toSkill(s, s, true)),
    ...(sharedIn.data ?? [])
      .filter((p) => sharedSkillFor.has(p.objective_id))
      .map((p) => toSkill(sharedSkillFor.get(p.objective_id)!, p, false)),
  ];
  for (const s of skills) {
    s.otherClasses = [...(classesWith.get(s.id) ?? [])]
      .filter((id) => id !== courseId)
      .map((id) => ({ id, name: courseName.get(id) ?? "Another class" }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  skills.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));

  return {
    ...toFrame({ course, periods: periods.data ?? [], units: units.data ?? [] }),
    marks: Object.fromEntries((activities.data ?? []).map((a) => [a.id as string, { changedAt: a.changed_at as string, notFinished: Boolean(a.not_finished) }])),
    notes: (activities.data ?? [])
      .filter((a) => isNoteKind(a.kind as string) && noteFor.has(a.note_id as string))
      .map((a) => {
        const n = noteFor.get(a.note_id as string)!;
        const f = n.file_id ? fileFor.get(n.file_id as string) : undefined;
        return {
          activityId: a.id as string,
          noteId: n.id as string,
          kind: n.kind as ClassNote["kind"],
          title: String(n.title ?? ""),
          url: (n.url as string | null) ?? null,
          file: f ? { id: f.id as string, name: String(f.name), mime: String(f.mime), bytes: Number(f.bytes) } : null,
          html: String(n.body_html ?? ""),
          text: String(n.body_text ?? ""),
          startsOn: (n.starts_on as string | null) ?? null,
          endsOn: (n.ends_on as string | null) ?? null,
          visible: Boolean(n.visible),
          unitId: (a.unit_id as string | null) ?? null,
          position: a.position as number,
        };
      }),
    labs: (activities.data ?? [])
      .filter((a) => a.kind === "lab")
      .map((a) => {
        const mine = (labAssignments.data ?? []).filter((x) => x.activity_id === a.id);
        return {
          activityId: a.id as string,
          labId: a.lab_id as string,
          archived: a.archived_at !== null,
          unitId: a.unit_id as string | null,
          position: a.position as number,
          started: mine.some((x) => startedAssignments.has(x.id as string)),
          assignments: mine.map((x) => ({
            id: x.id as string,
            periodId: x.class_id as string,
            opensAt: x.opens_at as string,
            dueAt: x.due_at as string | null,
            graded: Boolean(x.graded),
            completion: Boolean(x.completion),
            archived: x.archived_at !== null,
          })),
        };
      }),
    tests: (activities.data ?? [])
      .filter((a) => a.kind === "test" && testFor.has(a.assessment_id as string))
      .map((a) => {
        const t = testFor.get(a.assessment_id as string)!;
        return {
          activityId: a.id as string,
          testId: t.id as string,
          title: t.title as string,
          kind: t.kind as "quiz" | "test",
          status: t.status as "draft" | "published",
          archived: t.archived_at !== null,
          unitId: a.unit_id as string | null,
          position: a.position as number,
          timeLimitMinutes: t.time_limit_minutes as number,
          itemCount: (testItems.data ?? []).filter((x) => x.assessment_id === t.id).length,
          assignments: (testAssignments.data ?? [])
            .filter((x) => x.assessment_id === t.id)
            .map((x) => ({
              id: x.id as string,
              periodId: x.class_id as string,
              opensAt: x.opens_at as string,
              closesAt: (x.closes_at as string | null) ?? null,
              archived: x.archived_at !== null,
              graded: Boolean(x.graded),
            })),
        };
      }),
    videos: (activities.data ?? [])
      .filter((a) => a.kind === "video" && videoFor.has(a.video_id as string))
      .map((a) => {
        const v = videoFor.get(a.video_id as string)!;
        return {
          activityId: a.id as string,
          videoId: v.id as string,
          title: v.title as string,
          source: v.source as ClassVideo["source"],
          durationSeconds: (v.duration_seconds as number | null) ?? null,
          archived: v.archived_at !== null,
          unitId: a.unit_id as string | null,
          position: a.position as number,
          assignments: (videoAssignments.data ?? [])
            .filter((x) => x.video_id === v.id)
            .map((x) => ({
              id: x.id as string,
              periodId: x.class_id as string,
              opensAt: x.opens_at as string,
              dueAt: (x.due_at as string | null) ?? null,
              archived: x.archived_at !== null,
            })),
          questions: (videoQuestions.data ?? []).filter((q) => q.video_id === v.id).length,
          gradedQuestions: (videoQuestions.data ?? []).filter((q) => q.video_id === v.id && q.kind !== "reflection" && q.graded).length,
        };
      }),
    resources: (activities.data ?? [])
      .filter((a) => a.kind === "resource" && resourceFor.has(a.resource_id as string))
      .map((a) => {
        const r = resourceFor.get(a.resource_id as string)!;
        return {
          activityId: a.id as string,
          resourceId: r.id as string,
          title: r.title as string,
          visible: Boolean(r.visible),
          unitId: a.unit_id as string | null,
          position: a.position as number,
          text: String(r.body_text ?? "").slice(0, 20000),
          linkedTo: (resourceLinks.data ?? []).filter((l) => l.resource_id === r.id).map((l) => l.activity_id as string),
          pinnedAt: (r.pinned_at as string | null) ?? null,
        };
      }),
    handIns: (activities.data ?? [])
      .filter((a) => a.kind === "handin" && handInFor.has(a.hand_in_id as string))
      .map((a) => {
        const h = handInFor.get(a.hand_in_id as string)!;
        return {
          activityId: a.id as string,
          handInId: h.id as string,
          title: h.title as string,
          points: Number(h.points),
          archived: h.archived_at !== null,
          unitId: a.unit_id as string | null,
          position: a.position as number,
          assignments: (handInAssignments.data ?? [])
            .filter((x) => x.hand_in_id === h.id)
            .map((x) => ({
              id: x.id as string,
              periodId: x.class_id as string,
              opensAt: x.opens_at as string,
              dueAt: (x.due_at as string | null) ?? null,
              closesAt: (x.closes_at as string | null) ?? null,
              archived: x.archived_at !== null,
            })),
        };
      }),
    activities: (activities.data ?? [])
      .filter((a) => a.kind === "practice" && reviewFor.has(a.review_id))
      .map((a) => {
        const r = reviewFor.get(a.review_id)!;
        return {
          activityId: a.id,
          reviewId: r.id,
          title: r.title,
          status: r.status,
          archived: r.archived_at !== null,
          unitId: a.unit_id,
          position: a.position,
          skillCount: skillCount.get(r.id) ?? 0,
          skillIds: (reviewSkills.data ?? []).filter((x) => x.review_id === r.id).map((x) => x.objective_id as string),
          assignments: assignmentsFor.get(r.id) ?? [],
        };
      }),
    skills,
    otherClasses: (courses.data ?? [])
      .filter((c) => c.id !== courseId)
      .map((c) => ({ id: c.id, name: c.name, schoolYear: c.school_year, archived: c.archived_at !== null || c.closed_at !== null }))
      .sort((a, b) => Number(a.archived) - Number(b.archived) || b.schoolYear.localeCompare(a.schoolYear) || a.name.localeCompare(b.name)),
  };
}

/** Per-skill proficiency rows for a class: the whole class (periodId null) and each period. */
export async function getClassProficiency(
  courseId: string,
  skillIds?: string[],
): Promise<{ skillId: string; periodId: string | null; active: number; proficient: number }[]> {
  await io();
  const supabase = await createClient();
  const rows = () =>
    supabase
      .from("skill_proficiency_by_period")
      .select("objective_id, class_id, active_students, proficient_students")
      .eq("course_id", courseId)
      .order("objective_id")
      .order("class_id");
  const { data, error } = await (skillIds
    ? rowsFor(skillIds, (ids) =>
        supabase
          .from("skill_proficiency_by_period")
          .select("objective_id, class_id, active_students, proficient_students")
          .eq("course_id", courseId)
          .in("objective_id", ids)
          .order("objective_id")
          .order("class_id"),
      )
    : allRows(rows));
  if (error) throw new Error("Could not load proficiency.");
  return (data ?? []).map((r) => ({
    skillId: r.objective_id,
    periodId: r.class_id,
    active: r.active_students,
    proficient: r.proficient_students,
  }));
}

// ---------------------------------------------------------------------------
// The skill page

export type SkillQuestionStat = {
  questionId: string;
  /** Null = all of the class's periods together. */
  periodId: string | null;
  answers: number;
  correct: number;
  topWrongChoiceId: string | null;
  topWrongPicks: number;
  /** A number question: the most common wrong answer, by value (the plain form), and how many gave it. */
  topWrongValue: string | null;
  topWrongValuePicks: number;
};

export type ClassSkillDetail = {
  skill: ClassSkill;
  unit: ClassUnit | null;
  /** Practice in this class that uses it. */
  usedIn: { reviewId: string; title: string }[];
  stats: SkillQuestionStat[];
  proficiency: { periodId: string | null; active: number; proficient: number }[];
  /** Its questions held out of practice for a test (phase 8, check C). */
  held: { questionId: string; testTitle: string; assigned: boolean }[];
};

/** A skill as seen from one class, or null if it isn't in that class. */
export async function getClassSkill(
  content: ClassContent,
  skillId: string,
): Promise<ClassSkillDetail | null> {
  const skill = content.skills.find((s) => s.id === skillId);
  if (!skill) return null;
  await io();
  const supabase = await createClient();
  const reviewIds = content.activities.map((a) => a.reviewId);
  const [uses, stats, proficiency, held] = await Promise.all([
    rowsFor(reviewIds, (ids) =>
      supabase.from("review_objectives").select("review_id").eq("objective_id", skillId).in("review_id", ids).order("review_id"),
    ),
    allRows(() =>
      supabase
        .from("skill_question_stats")
        .select("question_id, class_id, answers, correct, top_wrong_choice_id, top_wrong_picks, top_wrong_value, top_wrong_value_picks")
        .eq("course_id", content.course.id)
        .eq("objective_id", skillId)
        .order("question_id")
        .order("class_id"),
    ),
    getClassProficiency(content.course.id, [skillId]),
    supabase.from("held_questions").select("question_id, assessment_title, assigned").eq("objective_id", skillId),
  ]);
  if (uses.error || stats.error || held.error) throw new Error("Could not load this skill.");
  const using = new Set((uses.data ?? []).map((u) => u.review_id));

  return {
    skill,
    unit: content.units.find((u) => u.id === skill.unitId) ?? null,
    usedIn: content.activities
      .filter((a) => using.has(a.reviewId))
      .map((a) => ({ reviewId: a.reviewId, title: a.title })),
    stats: (stats.data ?? []).map((r) => ({
      questionId: r.question_id,
      periodId: r.class_id,
      answers: r.answers,
      correct: r.correct,
      topWrongChoiceId: r.top_wrong_choice_id,
      topWrongPicks: r.top_wrong_picks,
      topWrongValue: (r.top_wrong_value as string | null) ?? null,
      topWrongValuePicks: (r.top_wrong_value_picks as number | null) ?? 0,
    })),
    proficiency: proficiency.map(({ periodId, active, proficient }) => ({ periodId, active, proficient })),
    held: (held.data ?? []).map((h) => ({
      questionId: h.question_id as string,
      testTitle: h.assessment_title as string,
      assigned: Boolean(h.assigned),
    })),
  };
}

/** The class a skill lives in (its home), if the signed-in teacher can open it. */
export async function homeClassOfSkill(skillId: string): Promise<string | null> {
  if (!isUuid(skillId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("learning_objectives")
    .select("course_id")
    .eq("id", skillId)
    .maybeSingle();
  if (error) throw new Error("Could not load this skill.");
  return data && (await getClassAccess(data.course_id)) ? data.course_id : null;
}

/**
 * Whether a skill is in a class: "here" (its home class, or shared with it),
 * the home class to go to instead, or null if it isn't the teacher's skill.
 */
export async function skillPlace(
  teacherId: string,
  courseId: string,
  skillId: string,
): Promise<"here" | { home: string } | null> {
  if (!isUuid(courseId) || !isUuid(skillId)) return null;
  await io();
  const supabase = await createClient();
  const [skill, share] = await Promise.all([
    supabase.from("learning_objectives").select("course_id").eq("id", skillId).eq("teacher_id", teacherId).maybeSingle(),
    supabase.from("course_shared_skills").select("course_id").eq("objective_id", skillId).eq("course_id", courseId).maybeSingle(),
  ]);
  if (skill.error || share.error) throw new Error("Could not load this skill.");
  if (!skill.data) return null;
  return skill.data.course_id === courseId || share.data ? "here" : { home: skill.data.course_id };
}

/** The other classes that have a skill (home or shared), for the "shared" note on editing pages. */
export async function otherClassesWithSkill(teacherId: string, skillId: string, exceptCourseId?: string): Promise<string[]> {
  if (!isUuid(skillId)) return [];
  await io();
  const supabase = await createClient();
  const [skill, shares] = await Promise.all([
    supabase.from("learning_objectives").select("course_id").eq("id", skillId).eq("teacher_id", teacherId).maybeSingle(),
    supabase.from("course_shared_skills").select("course_id").eq("objective_id", skillId),
  ]);
  if (skill.error || shares.error || !skill.data) return [];
  const ids = [skill.data.course_id, ...(shares.data ?? []).map((s) => s.course_id)];
  if (ids.length < 2) return [];
  const { data } = await supabase.from("courses").select("id, name").in("id", ids);
  return (data ?? [])
    .filter((c) => c.id !== exceptCourseId)
    .map((c) => c.name)
    .sort((a, b) => a.localeCompare(b));
}

/** The teacher's open classes, for choosing where a new practice or skill goes. */
export async function getClassChoices(teacherId: string): Promise<{ id: string; name: string; schoolYear: string; units: ClassUnit[] }[]> {
  await io();
  const supabase = await createClient();
  const [courses, units] = await Promise.all([
    supabase.from("courses").select("id, name, school_year").eq("teacher_id", teacherId).is("archived_at", null).is("closed_at", null),
    supabase.from("units").select("id, course_id, title, position").eq("teacher_id", teacherId).order("position"),
  ]);
  if (courses.error || units.error) throw new Error("Could not load your classes.");
  return (courses.data ?? [])
    .map((c) => ({
      id: c.id,
      name: c.name,
      schoolYear: c.school_year,
      units: (units.data ?? []).filter((u) => u.course_id === c.id).map(({ id, title, position }) => ({ id, title, position })),
    }))
    .sort((a, b) => b.schoolYear.localeCompare(a.schoolYear) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------

function countBy(keys: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

