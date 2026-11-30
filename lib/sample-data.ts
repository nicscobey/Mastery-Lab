// Fictional sample data for the initial dashboard milestone.
// Replace with real data access once persistence is introduced.

export type ReviewStatus = "Active" | "Draft" | "Closed";

export type ClassSummary = {
  id: string;
  name: string;
  period: string;
  studentCount: number;
  /** Students at or above the mastery target across assigned reviews. */
  studentsAtTarget: number;
  /** Average mastery across the class, 0–100. */
  averageMastery: number;
  assignedReviews: number;
};

export type ReviewSummary = {
  id: string;
  title: string;
  className: string | null;
  objectiveCount: number;
  questionCount: number;
  dueLabel: string | null;
  status: ReviewStatus;
  /** Share of assigned students who have reached the target, 0–100. */
  percentAtTarget: number;
};

export const teacher = {
  firstName: "Jordan",
  lastName: "Ellis",
  school: "Westbrook High School",
};

/** Mastery target applied to all reviews for now, 0–100. */
export const masteryTarget = 80;

export const classes: ClassSummary[] = [
  {
    id: "alg2-p1",
    name: "Algebra II",
    period: "Period 1",
    studentCount: 28,
    studentsAtTarget: 19,
    averageMastery: 81,
    assignedReviews: 3,
  },
  {
    id: "geo-p2",
    name: "Geometry",
    period: "Period 2",
    studentCount: 26,
    studentsAtTarget: 20,
    averageMastery: 84,
    assignedReviews: 2,
  },
  {
    id: "alg2-p3",
    name: "Algebra II",
    period: "Period 3",
    studentCount: 31,
    studentsAtTarget: 14,
    averageMastery: 66,
    assignedReviews: 3,
  },
  {
    id: "precalc-p5",
    name: "Precalculus",
    period: "Period 5",
    studentCount: 24,
    studentsAtTarget: 13,
    averageMastery: 73,
    assignedReviews: 1,
  },
];

export const recentReviews: ReviewSummary[] = [
  {
    id: "quadratics",
    title: "Solving Quadratic Equations",
    className: "Algebra II · Period 1",
    objectiveCount: 5,
    questionCount: 24,
    dueLabel: "Dec 4",
    status: "Active",
    percentAtTarget: 68,
  },
  {
    id: "congruence",
    title: "Triangle Congruence",
    className: "Geometry · Period 2",
    objectiveCount: 4,
    questionCount: 18,
    dueLabel: "Dec 6",
    status: "Active",
    percentAtTarget: 77,
  },
  {
    id: "exponential",
    title: "Exponential Growth and Decay",
    className: "Algebra II · Period 3",
    objectiveCount: 3,
    questionCount: 15,
    dueLabel: "Dec 9",
    status: "Active",
    percentAtTarget: 42,
  },
  {
    id: "unit-circle",
    title: "Unit Circle and Radian Measure",
    className: "Precalculus · Period 5",
    objectiveCount: 4,
    questionCount: 20,
    dueLabel: "Nov 25",
    status: "Closed",
    percentAtTarget: 54,
  },
  {
    id: "rational-expressions",
    title: "Simplifying Rational Expressions",
    className: null,
    objectiveCount: 3,
    questionCount: 12,
    dueLabel: null,
    status: "Draft",
    percentAtTarget: 0,
  },
];

export function getDashboardTotals() {
  const totalStudents = classes.reduce((sum, c) => sum + c.studentCount, 0);
  const studentsAtTarget = classes.reduce(
    (sum, c) => sum + c.studentsAtTarget,
    0,
  );
  const assignedReviews = classes.reduce(
    (sum, c) => sum + c.assignedReviews,
    0,
  );

  return {
    activeClasses: classes.length,
    totalStudents,
    assignedReviews,
    studentsAtTarget,
    percentAtTarget: Math.round((studentsAtTarget / totalStudents) * 100),
  };
}
