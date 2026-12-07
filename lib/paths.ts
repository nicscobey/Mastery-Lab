// Teacher-facing addresses for a review in one class (docs/review-classes-design.md §5.2).
// A review is in a class at most once (assignments_review_class_key), so the
// pair names the page. Students keep /assignments/[id].

export const classReviewPath = (reviewId: string, classId: string) => `/reviews/${reviewId}/classes/${classId}`;

export const studentActivityPath = (reviewId: string, classId: string, studentId: string) =>
  `${classReviewPath(reviewId, classId)}/students/${studentId}`;

/** "Chemistry · Period 3", or just the name. */
export const classLabel = (name: string, section: string | null) => (section ? `${name} · ${section}` : name);

// A class (a `courses` row) and what's inside it (docs/navigation-redesign-tech.md §3.1).
export const classPath = (courseId: string) => `/classes/${courseId}`;
export const classUnitsPath = (courseId: string) => `/classes/${courseId}/units`;
export const skillPath = (courseId: string, skillId: string) => `/classes/${courseId}/skills/${skillId}`;
export const periodPath = (courseId: string, periodId: string) => `/classes/${courseId}/periods/${periodId}`;
