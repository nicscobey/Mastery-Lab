// Limits for importing a whole Canvas course (docs/canvas-course-import-plan.md
// §4). The browser checks the first two so a teacher hears at once; the job on
// the server enforces all of them, whatever was uploaded. The bucket and the
// database have their own copies (migration 20261231120000).
export const COURSE_LIMITS = {
  /** The export the teacher picks. It's read in pieces, never loaded whole. */
  exportBytes: 4 * 1024 ** 3,
  /** What the browser uploads: the export without pictures, videos and files. */
  uploadBytes: 25 * 1024 ** 2,
  entries: 50_000,
  /** One file, unpacked. */
  entryBytes: 20 * 1024 ** 2,
  /** Everything read, unpacked. */
  totalBytes: 150 * 1024 ** 2,
  xmlDepth: 100,
  xmlNodes: 400_000,
  modules: 500,
  quizzes: 1_000,
  banks: 2_000,
  questions: 20_000,
  announcements: 500,
} as const;

/** A problem to show the teacher as it is. Anything else is a bug and gets a general message. */
export class CourseImportError extends Error {}
