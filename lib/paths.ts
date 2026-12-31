// Teacher-facing addresses. Everything a teacher builds lives in a class (a
// `courses` row): docs/navigation-redesign-tech.md §3 and
// docs/redesign-phase-3-plan.md. Students keep /assignments/[id].

import { filtersQuery, NO_FILTERS, type GradeFilters } from "@/lib/grade-filters";

/** "Chemistry · Period 3", or just the name. */
export const classLabel = (name: string, section: string | null) => (section ? `${name} · ${section}` : name);

const withQuery = (path: string, query: Record<string, string | null | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  const text = params.toString();
  return text ? `${path}?${text}` : path;
};

// Home's "See all" pages, and class news (docs/home-news-design.md).
export const needsAttentionPath = (courseId?: string | null) => withQuery("/needs-attention", { class: courseId });
export const NEEDS_GRADING = "/needs-grading";
export const COMING_UP = "/coming-up";
/** Quizzes and tests still open after their days. */
export const STILL_OPEN = "/still-open";
/** All of a student's work, beyond what Home shows. */
export const MY_WORK = "/my-work";
/** A student's grade in every class over time, on one graph. `from`: the class they came from, for the way back. */
export const gradesOverTimePath = (from?: string | null) => withQuery("/grades-over-time", { from });
/** Class news: the teacher's posts, a student's or an observer's. `class` shows one class. */
export const classNewsPath = (courseId?: string | null) => withQuery("/class-news", { class: courseId });
export const newClassNewsPath = (courseId?: string | null) => withQuery("/class-news/new", { class: courseId });
export const editClassNewsPath = (postId: string) => `/class-news/${postId}`;
export const NEWS_SETTINGS = "/profile/news";
/** Admin › Problems and ideas: what people sent with Help (docs/help-design.md). */
export const PROBLEMS_AND_IDEAS = "/admin/problems-and-ideas";

// A class and its tabs.
/** Its first tab: a teacher's Dashboard, a student's Overview. */
export const classPath = (courseId: string) => `/classes/${courseId}`;
/** The teacher's Overview tab: what their students and parents see first. */
export const classOverviewPath = (courseId: string) => `/classes/${courseId}/overview`;
/** A student's Unit work; `unit` opens one unit, `view` one way of listing it. */
export const classWorkPath = (courseId: string, options: { unit?: string | null; view?: "list" | "week" | null } = {}) =>
  withQuery(`/classes/${courseId}/work`, { unit: options.unit, view: options.view }) + (options.unit ? `#unit-${options.unit}` : "");
/** "Copy in a past class", into this one; `from` picks it, `unit` ticks one of its units. */
export const copyInPath = (courseId: string, options: { from?: string | null; unit?: string | null } = {}) => withQuery(`/classes/${courseId}/copy`, options);
/** The Units tab. */
export const classUnitsPath = (courseId: string) => `/classes/${courseId}/units`;
/** The Materials tab: everything in the class. `kind`, `show` and `unit` open it on a filter, `q` on what was found (lib/materials.ts). */
export const classMaterialsPath = (courseId: string, view: { kind?: string; show?: string; unit?: string; sort?: string; q?: string } = {}) =>
  withQuery(`/classes/${courseId}/materials`, { q: view.q, kind: view.kind, show: view.show, unit: view.unit, sort: view.sort });
/** The old period page; it redirects to the Students tab with that period selected (phase 4). */
export const periodPath = (courseId: string, periodId: string) => `/classes/${courseId}/periods/${periodId}`;
/** The Students tab; `period` selects one period. */
export const classStudentsPath = (courseId: string, periodId?: string | null) =>
  withQuery(`/classes/${courseId}/students`, { period: periodId });
/** The Students tab's groups; `set` is the one shown. */
export const classGroupsPath = (courseId: string, options: { period?: string | null; set?: string | null } = {}) =>
  withQuery(`/classes/${courseId}/students`, { view: "groups", period: options.period, set: options.set });
/** A period's groups on paper. */
export const printGroupsPath = (setId: string, periodId: string) => `/print/groups/${setId}/${periodId}`;
/** Where a student picks a team. */
export const pickTeamPath = (courseId: string, setId: string) => `/classes/${courseId}/teams/${setId}`;
/** The Grades tab; `period` selects one period, `unit` is a unit id, "none" or "all", `all` shows practice that isn't graded too. */
export const classGradesPath = (
  courseId: string,
  options: { period?: string | null; unit?: string | null; all?: boolean; semester?: number | null; filters?: GradeFilters } = {},
) => withQuery(`/classes/${courseId}/grades`, { period: options.period, unit: options.unit, all: options.all ? "1" : null, semester: options.semester ? String(options.semester) : null, ...(options.filters && filtersQuery(options.filters)) });
/** The Grades tab's CSV, with the same filters. */
export const classGradesCsvPath = (
  courseId: string,
  options: { period?: string | null; unit?: string | null; all?: boolean; semester?: number | null; filters?: GradeFilters } = {},
) => withQuery(`/classes/${courseId}/grades/export`, { period: options.period, unit: options.unit, all: options.all ? "1" : null, semester: options.semester ? String(options.semester) : null, ...(options.filters && filtersQuery(options.filters)) });
/** One student in a class. `period` keeps Previous / Next in the period you picked; `unit` is a unit id or "all". */
export const studentPath = (
  courseId: string,
  studentId: string,
  options: { period?: string | null; unit?: string | null; semester?: number | null } = {},
) =>
  withQuery(`/classes/${courseId}/students/${studentId}`, { period: options.period, unit: options.unit, semester: options.semester ? String(options.semester) : null });
/** Class settings: gradebook categories and course defaults. */
export const classSettingsPath = (courseId: string) => `/classes/${courseId}/settings`;
/** The Syllabus tab (R4): the teacher's editor, or the student's reading page. */
export const classSyllabusPath = (courseId: string) => `/classes/${courseId}/syllabus`;
/** Manage periods: add, rename, archive and reopen. */
export const managePeriodsPath = (courseId: string) => `/classes/${courseId}/periods`;

/** Arriving in the library from a class: what's added goes straight there. `unit` is a unit id, or null for No unit; `from` is the tab Done goes back to. */
export type LibraryInto = { courseId: string; unit?: string | null; from?: "units" | "materials" };
const intoQuery = (into?: LibraryInto | null) => (into ? { class: into.courseId, unit: into.unit === null ? "none" : into.unit, from: into.from === "materials" ? "materials" : null } : {});
/** The library (docs/library-design.md): teachers only. */
export const libraryPath = (into?: LibraryInto | null, view: { q?: string } = {}) => withQuery("/library", { q: view.q, ...intoQuery(into) });
/** One lesson or lab in the library. `query` keeps the search it was found with, for the way back. */
export const libraryItemPath = (itemId: string, query = "") => `/library/${itemId}${query ? `?${query}` : ""}`;

/** A class's rubrics (docs/rubrics-design.md): the list, a new one, and one to change. */
export const rubricsPath = (courseId: string) => `/classes/${courseId}/rubrics`;
export const newRubricPath = (courseId: string) => `${rubricsPath(courseId)}/new`;
export const rubricPath = (courseId: string, rubricId: string) => `${rubricsPath(courseId)}/${rubricId}`;
export const printRubricPath = (rubricId: string) => `/print/rubrics/${rubricId}`;

// Practice (a `reviews` row, placed in the class by its `activities` row).
export const practicePath = (courseId: string, reviewId: string) => `/classes/${courseId}/practice/${reviewId}`;
export const practiceEditPath = (courseId: string, reviewId: string) => `${practicePath(courseId, reviewId)}/edit`;
/** `assignmentId`: preview with that period's reference sheets. */
export const practicePreviewPath = (courseId: string, reviewId: string, assignmentId?: string) =>
  withQuery(`${practicePath(courseId, reviewId)}/preview`, { assignment: assignmentId });
/** One practice in one period (an `assignments` row; a practice is in a period at most once). */
export const practicePeriodPath = (courseId: string, reviewId: string, periodId: string) =>
  `${practicePath(courseId, reviewId)}/periods/${periodId}`;
export const practiceStudentPath = (courseId: string, reviewId: string, periodId: string, studentId: string) =>
  `${practicePeriodPath(courseId, reviewId, periodId)}/students/${studentId}`;
export const newPracticePath = (courseId: string, unitId?: string | null) =>
  withQuery(`/classes/${courseId}/practice/new`, { unit: unitId });

// Labs (an `activities` row of kind lab: the same lab can be in a class
// twice, so it's addressed by the activity; phase 7, decision 8).
/** `period` shows that period's results. */
export const labActivityPath = (courseId: string, activityId: string, periodId?: string | null) =>
  withQuery(`/classes/${courseId}/labs/${activityId}`, { period: periodId });
/** Goes to the first of a lab's proofs waiting to be read. */
export const labProofsPath = (courseId: string, activityId: string, periodId?: string | null) => withQuery(`/classes/${courseId}/labs/${activityId}/proofs`, { period: periodId });

// Tests (an `assessments` row, placed in a class as an activity).
export const testPath = (courseId: string, testId: string, tab?: "questions" | "settings" | "periods") => withQuery(`/classes/${courseId}/tests/${testId}`, { tab });

// Videos (a `videos` row, placed in a class as an activity: docs/unit-videos-design.md).
/** `tab` opens one tab of its page. */
export const videoPath = (courseId: string, videoId: string, tab?: "video" | "settings" | "periods" | "results") =>
  withQuery(`/classes/${courseId}/videos/${videoId}`, { tab });
/** The student's page for a video in their period (a `video_assignments` row). */
export const studentVideoPath = (periodVideoId: string) => `/videos/${periodVideoId}`;

// Resources (a `resources` row, placed in a class as an activity: docs/resources-design.md §4).
export const resourcePath = (courseId: string, resourceId: string) => `/classes/${courseId}/resources/${resourceId}`;
/** The student's page for a resource (any period of its class). */
export const studentResourcePath = (resourceId: string) => `/resources/${resourceId}`;
// Notes (a `unit_notes` row with its `note_parts`: docs/notes-design.md).
export const notesPath = (courseId: string, noteId: string) => `/classes/${courseId}/notes/${noteId}`;
/** The student's page for notes (any period of its class); `show` opens the answer key. */
export const studentNotesPath = (noteId: string, show?: "finished" | null) => withQuery(`/notes/${noteId}`, { show });
/** Notes made here, on paper: the handout, the answer key, or (for a teacher) the slides. */
export const printNotesPath = (noteId: string, part: "student" | "finished" | "slides") => `/print/notes/${noteId}?part=${part}`;
// Hand-ins (a `hand_ins` row, placed in a class as an activity: docs/hand-in-grader-calendar-design.md).
/** Where the teacher checks in papers (docs/how-submitted-design.md). */
export const checkInPath = (courseId: string, handInId: string, assignmentId?: string) => `/classes/${courseId}/hand-ins/${handInId}/check-in${assignmentId ? `?period=${assignmentId}` : ""}`;
export const handInPath = (courseId: string, handInId: string, tab?: "instructions" | "settings" | "periods" | "results") =>
  withQuery(`/classes/${courseId}/hand-ins/${handInId}`, { tab });
/** The student's page for a hand-in in their period (a `hand_in_assignments` row). */
export const studentHandInPath = (periodHandInId: string) => `/hand-ins/${periodHandInId}`;
/** In place of a period: every period of a hand-in or an assessment, to grade together. */
export const ALL_PERIODS = "all";
/** The grader: one student's hand-in in one period (docs/review/grader.md). Without a student: the first to grade. */
export const graderPath = (courseId: string, handInId: string, periodId: string, studentId?: string) =>
  `/classes/${courseId}/hand-ins/${handInId}/grade?period=${periodId}${studentId ? `&student=${studentId}` : ""}`;

// Skills (a `learning_objectives` row: its home class, or shared with this one).
export const skillPath = (courseId: string, skillId: string) => `/classes/${courseId}/skills/${skillId}`;
export const skillEditPath = (courseId: string, skillId: string) => `${skillPath(courseId, skillId)}/edit`;
export const newSkillPath = (courseId: string, unitId?: string | null) =>
  withQuery(`/classes/${courseId}/skills/new`, { unit: unitId });
/** `type` starts it as that kind; `back` returns to the practice it was opened from (lib/question-types.ts). */
export const newQuestionPath = (courseId: string, skillId: string, query: { type?: string | null; back?: string | null; passage?: string | null; after?: string | null } = {}) =>
  withQuery(`${skillPath(courseId, skillId)}/questions/new`, query);
export const questionEditPath = (courseId: string, skillId: string, questionId: string, back?: string | null) =>
  withQuery(`${skillPath(courseId, skillId)}/questions/${questionId}/edit`, { back });
/** Back to the practice or assessment a question was opened from; `added` names a question just made there. */
export const questionBackPath = (courseId: string, back: { kind: "practice" | "test"; id: string }, added?: string | null) =>
  withQuery(back.kind === "practice" ? practicePath(courseId, back.id) : `/classes/${courseId}/tests/${back.id}`, { tab: back.kind === "practice" ? "skills" : "questions", added });
/** Shared passages (K5): a new one in this skill, or one to edit. */
export const newPassagePath = (courseId: string, skillId: string) => `${skillPath(courseId, skillId)}/passages/new`;
export const passageEditPath = (courseId: string, skillId: string, passageId: string) =>
  `${skillPath(courseId, skillId)}/passages/${passageId}`;
/** Canvas import into this class; `skillId` preselects that skill as the destination. */
export const skillImportPath = (courseId: string, skillId?: string) =>
  withQuery(`/classes/${courseId}/skills/import`, { skill: skillId });

/** Import a whole Canvas course into this class; `report` shows an earlier import's report. */
export const courseImportPath = (courseId: string, report?: string | null) =>
  withQuery(`/classes/${courseId}/import`, { report });

// The student's own view of a test in their period: start page, sitting and result.
export const studentTestPath = (periodTestId: string) => `/tests/${periodTestId}`;
/** "Practice what you missed" on a quiz or test (docs/after-score-design.md); `skill`: start with this one. */
export const missedPracticePath = (periodTestId: string, skill?: string) => `/tests/${periodTestId}/practice${skill ? `?skill=${skill}` : ""}`;
export const testPreviewPath = (courseId: string, testId: string) => `/classes/${courseId}/tests/${testId}/preview`;
export const testResultsPath = (courseId: string, testId: string, periodId: string) =>
  `/classes/${courseId}/tests/${testId}/periods/${periodId}`;
/** The typed answers marked wrong on one question, to accept some of them. */
export const testWrongAnswersPath = (courseId: string, testId: string, periodId: string, questionId: string) =>
  `${testResultsPath(courseId, testId, periodId)}/questions/${questionId}`;
/** "Grade answers": the typed and paper answers in one period; `student` opens one student's. */
export const testGradePath = (courseId: string, testId: string, periodId: string, student?: string | null) =>
  withQuery(`${testResultsPath(courseId, testId, periodId)}/grade`, { student });
export const testPaperPath = (courseId: string, testId: string, attemptId: string) =>
  `/classes/${courseId}/tests/${testId}/attempts/${attemptId}`;
export const testLivePath = (courseId: string, testId: string, periodId?: string | null) =>
  withQuery(`/classes/${courseId}/tests/${testId}/live`, { period: periodId });

/** Admin › Classes, with one teacher's. */
export const adminClassesOf = (teacherId: string) => `/admin/classes?teacher=${teacherId}`;
/** One person, in Admin › People. */
export const adminPersonPath = (personId: string) => `/admin/people/${personId}`;

// An observer's pages for one student (docs/class-overview-design.md §4).
export const familyStudentPath = (studentId: string) => `/family/${studentId}`;
/** An observer's pages about one student, beside their Home: the same page of another student is one press away. */
export type ObservedPage = "classes" | "grades" | "skills" | "coming-up" | "news" | "attendance" | "conduct";
export const observedPath = (studentId: string, page?: ObservedPage) => (page ? `${familyStudentPath(studentId)}/${page}` : familyStudentPath(studentId));
/** A student's attendance or conduct, every date: an observer's page, or (without a student) their own. `classId`: that class only. */
export const recordPath = (studentId: string | null, page: "attendance" | "conduct", classId?: string | null) =>
  withQuery(studentId ? observedPath(studentId, page) : `/${page}`, { class: classId });
/** The classes of the student they looked at last. */
export const OBSERVED_CLASSES = "/family/classes";
export const familyClassPath = (studentId: string, courseId: string) => `/family/${studentId}/classes/${courseId}`;
export const familyGradesPath = (studentId: string, courseId: string, semester?: number | null) =>
  withQuery(`${familyClassPath(studentId, courseId)}/grades`, { semester: semester ? String(semester) : null });
export const familySyllabusPath = (studentId: string, courseId: string) => `${familyClassPath(studentId, courseId)}/syllabus`;
export const familyReadPath = (studentId: string, courseId: string, kind: "resource" | "file" | "notes", itemId: string) =>
  `${familyClassPath(studentId, courseId)}/read/${kind}/${itemId}`;

/** Grading one item: every period with work waiting, at once. */
export function gradeItemPath(i: { key: string; courseId: string; assessmentId: string | null; handInId: string | null; labId: string | null; periods: { id: string; waiting: number; papers: number }[] }): string {
  if (i.labId) return labProofsPath(i.courseId, i.key);
  const files = i.periods.filter((p) => p.waiting > p.papers);
  const period = files.length > 1 ? ALL_PERIODS : (files[0] ?? i.periods[0]).id;
  return i.assessmentId ? testGradePath(i.courseId, i.assessmentId, period) : graderPath(i.courseId, i.handInId!, period);
}

/** Papers have no file to open: their scores are typed in Grades, which shows just the ones waiting. */
export function typeScoresPath(i: { key: string; courseId: string; periods: { id: string; papers: number }[] }): string {
  const papers = i.periods.filter((p) => p.papers > 0);
  return classGradesPath(i.courseId, { unit: "all", period: papers.length === 1 ? papers[0].id : null, filters: { ...NO_FILTERS, items: [i.key], status: ["to_grade"] } });
}

// The school office's page (docs/observers-design.md).
export const OBSERVERS = "/observers";
export const IMPORT_OBSERVERS = "/observers/import";
/** `student`: already picked. */
export const inviteObserverPath = (studentId?: string | null) => withQuery("/observers/invite", { student: studentId });
export const JOIN = "/join";
