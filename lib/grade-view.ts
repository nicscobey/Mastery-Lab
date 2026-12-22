// Points or percent on the Grades page (docs/class-grade-design.md, "Points
// or percent"). It only changes how a score is written, never the score.
// Pure, safe in client components.

export type GradeView = "percent" | "points";
/** A class's default. mixed: assessments in points, everything else in percent. */
export type CourseGradeView = "mixed" | GradeView;

export const COURSE_GRADE_VIEWS: { id: CourseGradeView; label: string }[] = [
  { id: "mixed", label: "Points for assessments, percent for the rest" },
  { id: "percent", label: "Percent" },
  { id: "points", label: "Points" },
];

export const toCourseGradeView = (v: unknown): CourseGradeView => (v === "percent" || v === "points" ? v : "mixed");
export const toItemGradeView = (v: unknown): GradeView | null => (v === "percent" || v === "points" ? v : null);

/** What an item is shown as: its own choice, else the class's. */
export const itemGradeView = (kind: string, own: GradeView | null, course: CourseGradeView): GradeView =>
  own ?? (course === "mixed" ? (kind === "test" ? "points" : "percent") : course);
