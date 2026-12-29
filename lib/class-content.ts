import { waits } from "@/lib/library/tests";
import { GRADED_TYPES } from "@/lib/graded-answers";
import { io } from "next/cache";
import { getClassAccess, type ClassAccess } from "@/lib/class-access";
import { getOwnCourses } from "@/lib/own-courses";
import { isUuid } from "@/lib/classes";
import { allRows, rowsFor, type RowQuery } from "@/lib/supabase/rows";
import { NOTE_PARTS, NOTE_VIDEOS, toParts, toVideos, type NotePartRow, type NotesPart, type NotesVideo, type NoteVideoRow } from "@/lib/notes";
import { isNoteKind, type NoteKind } from "@/lib/unit-notes";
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
  assignments: { id: string; periodId: string; opensAt: string; dueAt: string | null; mode: "formative" | "graded"; archived: boolean }[];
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
  /** Questions picked from the library that the teacher hasn't said yes to: it can't be assigned yet. */
  toCheck: number;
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

/** A heading, text, link, file or notes in a unit's list (U2, U3: `activities` rows with a `unit_notes` row). */
export type ClassNote = {
  activityId: string;
  noteId: string;
  kind: NoteKind;
  /** A heading's, link's, file's or notes' title ("" for text). */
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
  /** Notes: their files, their videos, the periods that have the answer key, and the ones that wait for them all. */
  parts: NotesPart[];
  videos: NotesVideo[];
  given: string[];
  waits: string[];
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
  /** By activity: scores as points or percent, where it isn't the class's way (Grades reads it with toItemGradeView). */
  gradeViews: Record<string, unknown>;
  /** The teacher's other classes (for Share and Copy). */
  otherClasses: OtherClass[];
};

/** The top of a class's pages, and which class it is: no items or skills. */
export type ClassFrame = Pick<ClassContent, "course" | "periods" | "units">;

/** The class's frame and what can be assigned: no skills, resources, headings or text. */
export type ClassWork = Omit<ClassContent, "skills" | "resources" | "notes" | "otherClasses">;

/** A skill's name and place, without its questions counted or its other classes looked up. */
export type PlainSkill = Omit<ClassSkill, "activeQuestions" | "heldQuestions" | "otherClasses">;

/** What's in the class by name and place, without counting every skill's questions or reading every page's words. */
export type ClassOutline = Omit<ClassContent, "skills" | "resources" | "notes"> & { skills: PlainSkill[]; resources: Omit<ClassResource, "text">[] };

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
    getOwnCourses(teacherId),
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

// Three sizes: a page asks for the smallest that has what it shows.
type Size = "all" | "outline" | "work";

/** Everything the Units tab needs, or null if it isn't the teacher's class. */
export const getClassContent = (teacherId: string, courseId: string): Promise<ClassContent | null> => load(teacherId, courseId, "all");

/** Names and places only: in a big class, its questions are thousands of rows and its pages' words most of what's sent. */
export const getClassOutline = (teacherId: string, courseId: string): Promise<ClassOutline | null> => load(teacherId, courseId, "outline");

/** What can be assigned, without skills, resources or text (Grades, Overview): far less to read in a big class. */
export const getClassWork = (teacherId: string, courseId: string): Promise<ClassWork | null> => load(teacherId, courseId, "work");

const none = Promise.resolve({ data: [], error: null });

// An item with what it is and where it's assigned, in one request: read apart,
// a class's items took 15. The database hands out at most 1,000 rows of each
// inner list per item, far more than an item has.
const ASSIGNED = "id, class_id, opens_at, archived_at";
const ITEM = `id, kind, lab_id, unit_id, position, archived_at, changed_at, not_finished, grade_view,
  reviews(id, title, status, archived_at, review_objectives(objective_id), assignments(${ASSIGNED}, due_at, mode)),
  lab_assignments(${ASSIGNED}, due_at, graded, completion),
  assessments(id, title, kind, status, time_limit_minutes, archived_at, library_unread, assessment_items(id), assessment_assignments(${ASSIGNED}, closes_at, graded)),
  videos(id, title, source, duration_seconds, archived_at, video_questions(kind, graded), video_assignments(${ASSIGNED}, due_at)),
  hand_ins(id, title, points, archived_at, hand_in_assignments(${ASSIGNED}, due_at, closes_at))`;
const RESOURCE = "id, title, visible, pinned_at, resource_links(activity_id, position)";
const RESOURCE_NAMES = `, resources!activities_resource_id_fkey(${RESOURCE})`;
const RESOURCE_OR_NOTE = `, resources!activities_resource_id_fkey(${RESOURCE}, body_text),
  unit_notes(id, kind, title, body_html, body_text, starts_on, ends_on, visible, url, content_files(id, name, mime, bytes), ${NOTE_PARTS}, ${NOTE_VIDEOS}, note_gives(class_id), note_waits(class_id))`;

type Assigned = { id: string; class_id: string; opens_at: string; archived_at: string | null };
type ItemRow = {
  id: string;
  kind: string;
  lab_id: string | null;
  unit_id: string | null;
  position: number;
  archived_at: string | null;
  changed_at: string;
  not_finished: boolean | null;
  grade_view: unknown;
  // Null: another kind of item, or one that can't be read.
  reviews: {
    id: string;
    title: string;
    status: "draft" | "published";
    archived_at: string | null;
    review_objectives: { objective_id: string }[];
    assignments: (Assigned & { due_at: string | null; mode: "formative" | "graded" })[];
  } | null;
  lab_assignments: (Assigned & { due_at: string | null; graded: boolean; completion: boolean })[];
  assessments: {
    id: string;
    title: string;
    kind: "quiz" | "test";
    status: "draft" | "published";
    time_limit_minutes: number;
    archived_at: string | null;
    library_unread: string[];
    assessment_items: { id: string }[];
    assessment_assignments: (Assigned & { closes_at: string | null; graded: boolean })[];
  } | null;
  videos: {
    id: string;
    title: string;
    source: ClassVideo["source"];
    duration_seconds: number | null;
    archived_at: string | null;
    video_questions: { kind: string; graded: boolean }[];
    video_assignments: (Assigned & { due_at: string | null })[];
  } | null;
  hand_ins: {
    id: string;
    title: string;
    points: number | string;
    archived_at: string | null;
    hand_in_assignments: (Assigned & { due_at: string | null; closes_at: string | null })[];
  } | null;
  /** Only when asked for (getClassContent). */
  resources?: { id: string; title: string; visible: boolean; body_text?: string | null; pinned_at: string | null; resource_links: { activity_id: string }[] } | null;
  unit_notes?: {
    id: string;
    kind: ClassNote["kind"];
    title: string | null;
    body_html: string | null;
    body_text: string | null;
    starts_on: string | null;
    ends_on: string | null;
    visible: boolean;
    url: string | null;
    content_files: { id: string; name: string; mime: string; bytes: number | string } | null;
    note_parts: NotePartRow[];
    note_videos: NoteVideoRow[];
    note_gives: { class_id: string }[];
    note_waits: { class_id: string }[];
  } | null;
};

/** Every item in a class, in the Units tab's order, each with its own lists in a fixed order. */
const classItems = (supabase: Db, courseId: string, size: Size) =>
  allRows<ItemRow>(() => {
    const items = supabase
      .from("activities")
      .select((ITEM + (size === "all" ? RESOURCE_OR_NOTE : size === "outline" ? RESOURCE_NAMES : "")) as string)
      .eq("course_id", courseId)
      .order("position")
      .order("id")
      .order("objective_id", { referencedTable: "reviews.review_objectives" })
      .order("id", { referencedTable: "reviews.assignments" })
      .order("id", { referencedTable: "lab_assignments" })
      .order("id", { referencedTable: "assessments.assessment_assignments" })
      .order("id", { referencedTable: "videos.video_assignments" })
      .order("id", { referencedTable: "hand_ins.hand_in_assignments" });
    return (size !== "work" ? items.order("position", { referencedTable: "resources.resource_links" }) : items) as unknown as RowQuery<ItemRow>;
  });

async function load(teacherId: string, courseId: string, size: Size): Promise<ClassContent | null> {
  if (!isUuid(courseId)) return null;
  await io();
  const supabase = await createClient();
  const everything = size !== "work";

  const [courses, periods, units, activities, homeSkills, sharedIn] = await Promise.all([
    ...frameQueries(supabase, teacherId, courseId),
    classItems(supabase, courseId, size),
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

  const items = activities.data ?? [];
  const labAssignments = items.flatMap((a) => (a.kind === "lab" ? a.lab_assignments : []));
  const sharedIds = (sharedIn.data ?? []).map((s) => s.objective_id);
  const homeIds = (homeSkills.data ?? []).map((s) => s.id);
  // Only these need each skill's questions and classes.
  const skillIds = size === "all" ? [...homeIds, ...sharedIds] : [];

  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const unread = items.flatMap((a) => (a.assessments?.library_unread.length ? [a.assessments] : []));
  const [sharedSkills, shares, questions, held, labAttempts, waiting] = await Promise.all([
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
    rowsFor(skillIds, (ids) =>
      supabase.from("held_questions").select("question_id").in("objective_id", ids).order("question_id").order("assessment_id"),
    ),
    rowsFor(labAssignments.map((a) => a.id), (ids) => everyone.from("lab_attempts").select("assignment_id").in("assignment_id", ids).order("id")),
    rowsFor(unread.map((t) => t.id), (ids) =>
      supabase.from("assessment_items").select("assessment_id, question:questions!inner(library_key)").in("assessment_id", ids).not("question.library_key", "is", null).order("id"),
    ),
  ]);
  if (sharedSkills.error || shares.error || questions.error || held.error || labAttempts.error || waiting.error) throw new Error("Could not load this class.");
  const startedAssignments = new Set((labAttempts.data ?? []).map((a) => a.assignment_id as string));

  const waitsFor = new Map(unread.map((t) => [t.id, t.library_unread]));
  const toCheck = countBy(
    (waiting.data ?? []).filter((w) => waits({ libraryKey: (w.question as unknown as { library_key: string }).library_key }, waitsFor.get(w.assessment_id) ?? [])).map((w) => w.assessment_id as string),
  );
  const heldIds = new Set((held.data ?? []).map((h) => h.question_id as string));
  const activeCount = countBy((questions.data ?? []).filter((q) => !heldIds.has(q.id)).map((q) => q.objective_id));
  const heldCount = countBy((questions.data ?? []).filter((q) => heldIds.has(q.id)).map((q) => q.objective_id));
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
    marks: Object.fromEntries(items.map((a) => [a.id, { changedAt: a.changed_at, notFinished: Boolean(a.not_finished) }])),
    gradeViews: Object.fromEntries(items.flatMap((a) => (a.grade_view === null ? [] : [[a.id, a.grade_view]]))),
    notes: items.flatMap((a): ClassNote[] => {
      const n = a.unit_notes;
      if (!isNoteKind(a.kind) || !n) return [];
      const f = n.content_files;
      return [
        {
          ...placeOf(a),
          noteId: n.id,
          kind: n.kind,
          title: String(n.title ?? ""),
          url: n.url ?? null,
          file: f ? { id: f.id, name: String(f.name), mime: String(f.mime), bytes: Number(f.bytes) } : null,
          html: String(n.body_html ?? ""),
          text: String(n.body_text ?? ""),
          startsOn: n.starts_on ?? null,
          endsOn: n.ends_on ?? null,
          visible: Boolean(n.visible),
          parts: toParts(n.note_parts),
          videos: toVideos(n.note_videos),
          given: (n.note_gives ?? []).map((g) => g.class_id),
          waits: (n.note_waits ?? []).map((w) => w.class_id),
        },
      ];
    }),
    labs: items
      .filter((a) => a.kind === "lab")
      .map((a) => ({
        ...placeOf(a),
        labId: a.lab_id as string,
        archived: a.archived_at !== null,
        started: a.lab_assignments.some((x) => startedAssignments.has(x.id)),
        assignments: a.lab_assignments.map((x) => ({ ...assignedOf(x), dueAt: x.due_at, graded: Boolean(x.graded), completion: Boolean(x.completion) })),
      })),
    tests: items.flatMap((a): ClassTest[] => {
      const t = a.assessments;
      if (a.kind !== "test" || !t) return [];
      return [
        {
          ...placeOf(a),
          testId: t.id,
          title: t.title,
          kind: t.kind,
          status: t.status,
          archived: t.archived_at !== null,
          timeLimitMinutes: t.time_limit_minutes,
          itemCount: t.assessment_items.length,
          toCheck: toCheck.get(t.id) ?? 0,
          assignments: t.assessment_assignments.map((x) => ({ ...assignedOf(x), closesAt: x.closes_at ?? null, graded: Boolean(x.graded) })),
        },
      ];
    }),
    videos: items.flatMap((a): ClassVideo[] => {
      const v = a.videos;
      if (a.kind !== "video" || !v) return [];
      return [
        {
          ...placeOf(a),
          videoId: v.id,
          title: v.title,
          source: v.source,
          durationSeconds: v.duration_seconds ?? null,
          archived: v.archived_at !== null,
          assignments: v.video_assignments.map((x) => ({ ...assignedOf(x), dueAt: x.due_at ?? null })),
          questions: v.video_questions.length,
          gradedQuestions: v.video_questions.filter((q) => q.kind !== "reflection" && q.graded).length,
        },
      ];
    }),
    resources: items.flatMap((a): ClassResource[] => {
      const r = a.resources;
      if (a.kind !== "resource" || !r) return [];
      return [
        {
          ...placeOf(a),
          resourceId: r.id,
          title: r.title,
          visible: Boolean(r.visible),
          text: String(r.body_text ?? "").slice(0, 20000),
          linkedTo: r.resource_links.map((l) => l.activity_id),
          pinnedAt: r.pinned_at ?? null,
        },
      ];
    }),
    handIns: items.flatMap((a): ClassHandIn[] => {
      const h = a.hand_ins;
      if (a.kind !== "handin" || !h) return [];
      return [
        {
          ...placeOf(a),
          handInId: h.id,
          title: h.title,
          points: Number(h.points),
          archived: h.archived_at !== null,
          assignments: h.hand_in_assignments.map((x) => ({ ...assignedOf(x), dueAt: x.due_at ?? null, closesAt: x.closes_at ?? null })),
        },
      ];
    }),
    activities: items.flatMap((a): ClassActivity[] => {
      const r = a.reviews;
      if (a.kind !== "practice" || !r) return [];
      return [
        {
          ...placeOf(a),
          reviewId: r.id,
          title: r.title,
          status: r.status,
          archived: r.archived_at !== null,
          skillCount: r.review_objectives.length,
          skillIds: r.review_objectives.map((x) => x.objective_id),
          assignments: r.assignments.map((x) => ({ ...assignedOf(x), dueAt: x.due_at, mode: x.mode })),
        },
      ];
    }),
    skills,
    otherClasses: (courses.data ?? [])
      .filter((c) => c.id !== courseId)
      .map((c) => ({ id: c.id, name: c.name, schoolYear: c.school_year, archived: c.archived_at !== null || c.closed_at !== null }))
      .sort((a, b) => Number(a.archived) - Number(b.archived) || b.schoolYear.localeCompare(a.schoolYear) || a.name.localeCompare(b.name)),
  };
}

const placeOf = (a: ItemRow) => ({ activityId: a.id, unitId: a.unit_id, position: a.position });
const assignedOf = (x: Assigned) => ({ id: x.id, periodId: x.class_id, opensAt: x.opens_at, archived: x.archived_at !== null });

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

