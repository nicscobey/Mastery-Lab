// Database errors (messages start with "mastery_lab:", design §7) turned into
// sentences a teacher can act on.

export type DbError = { code?: string; message: string };

/** Turns a database error into something a teacher can act on. */
/** Due moved past the period's Grade locks (assignments_lock_after_due). */
export const LOCK_AFTER_DUE =
  "Due can't be after Grade locks. On the practice's Periods & progress, move Grade locks later (or clear it), then change Due.";
/** Opening moved to or past the period's Grade locks (assignments_lock_after_open). */
export const LOCK_AFTER_OPEN =
  "Grade locks has to be after the practice opens. On the practice's Periods & progress, move Grade locks later (or clear it) first.";

export function explain(error: DbError): string {
  if (error.code === "42501") return "You don't have permission to do that.";
  // Archiving and reopening a period (archive_class / unarchive_class).
  if (
    error.message.includes("graded assignment in this class still has a deadline in the future") ||
    error.message.includes("cannot archive a class while a live graded assignment")
  ) {
    return "A graded practice in this period still has a deadline that hasn't passed (extensions included). You can archive the period once every deadline has passed.";
  }
  if (error.message.includes("class is already archived")) return "This period is already archived.";
  if (error.message.includes("class is not archived")) return "This period isn't archived.";
  if (error.message.includes("cannot unarchive class")) {
    return "This period can't be reopened: a practice in it no longer has 10 active questions for each of its skills. Add or activate questions, or close that practice for this period first.";
  }
  if (error.message.includes("pool invariant P")) {
    return "A period practicing this skill would be left with fewer than 10 active questions on it. Add or activate another question first.";
  }
  if (error.message.includes("used by a live assignment")) {
    return "A period is practicing this skill, so it can't be archived.";
  }
  if (error.message.includes("used by a published review")) {
    return "This skill is used by a published practice, so it can't be archived.";
  }
  if (error.message.includes("objective is archived")) {
    return "This skill is archived. Unarchive it first.";
  }
  if (error.message.includes("issued questions cannot be edited")) {
    return "Students have already seen this question, so it can't be changed. Duplicate it and edit the copy instead.";
  }
  if (error.message.includes("issued questions cannot be deleted")) {
    return "Students have already seen this question, so it can't be deleted. Archive it instead.";
  }
  if (error.message.includes("revision of this one")) {
    return "Another question was copied from this one, so it can't be deleted. Archive it instead.";
  }
  if (error.message.includes("review cannot be published") || error.message.includes("must stay publishable")) {
    return error.message.includes("has no objectives")
      ? "Add at least one skill before publishing."
      : "Every skill in a published practice needs at least 10 active questions and can't be archived.";
  }
  if (error.message.includes("already assigned to this class")) {
    return "That period already has this practice. Duplicate the practice and assign the copy, for example as a retake.";
  }
  if (error.message.includes("only published, non-archived reviews can be assigned")) {
    return "Publish the practice before assigning it to a period.";
  }
  if (error.message.includes("are archived or have fewer than 10 active questions")) {
    return "Every skill needs at least 10 active questions and can't be archived.";
  }
  if (error.message.includes("settings are locked after the first attempt")) {
    return "Students have started practicing, so the opening time can no longer change.";
  }
  if (error.message.includes("due_after_open") || error.message.includes("assignments_due_after_open")) {
    return "The due date must be after the opening time.";
  }
  if (error.message.includes("assignment_has_history")) {
    return "Something has already happened in this period (practice, grades or deadline changes), so the practice can't be removed. Close it instead.";
  }
  if (error.message.includes("can be archived only after every effective deadline")) {
    return "A graded practice can be closed only after every deadline, including extensions, has passed.";
  }
  if (error.message.includes("must be later than the current one")) {
    return "The new deadline must be later than the current one.";
  }
  if (error.message.includes("after any result is finalized")) {
    return "Grades have already been finalized in this period, so its deadline can't change.";
  }
  if (error.message.includes("only gain objectives before any student has practiced")) {
    return "Students in this period have already practiced this graded practice, so its skills can't change. Duplicate the practice and assign the copy instead.";
  }
  if (error.message.includes("only be removed before any student has practiced")) {
    return "Students in this period have already practiced, so skills can't be removed.";
  }
  if (error.message.includes("already in this assignment")) {
    return "That period already has that skill.";
  }
  if (error.message.includes("needs at least one objective")) {
    return "A period needs at least one skill for this practice.";
  }
  if (error.message.includes("questions_per_attempt")) {
    return "Questions per attempt must be between 1 and 50.";
  }
  if (error.message.includes("result is already finalized")) {
    return "This student's grade is already finalized, so their deadline can't change. You can adjust the grade instead.";
  }
  if (error.message.includes("later than the student's current effective deadline")) {
    return "The new deadline must be later than the student's current deadline.";
  }
  if (error.message.includes("student is not actively enrolled")) {
    return "That student isn't in the period anymore.";
  }
  if (error.message.includes("only finalized results can be overridden")) {
    return "Finalize this student's grade before adjusting it.";
  }
  if (error.message.includes("not flagged for review")) {
    return "This grade isn't flagged for review.";
  }
  if (error.message.includes("formative assignments are never finalized")) {
    return "Ungraded practice doesn't have grades.";
  }
  // Students tab and one student (phase 4).
  if (error.message.includes("already in another period of this class")) {
    return "This student is already in another period of this class. To switch them, use Change period on their page.";
  }
  if (error.message.includes("student is already in that period")) return "This student is already in that period.";
  if (error.message.includes("the new period is archived")) return "That period is archived. Reopen it first, or choose another.";
  if (error.message.includes("student is not actively enrolled")) return "This student isn't in that period anymore.";
  if (error.message.includes("extra time must be")) return "Choose None, 1.5× or 2×.";
  // Tests (phase 8).
  // (The database said "test" before 20261222120000; both are matched.)
  if (/an? (test|assessment) needs at least one question/.test(error.message)) return "Add at least one question first.";
  if (/a draft question is on this (test|assessment)/.test(error.message)) {
    return "A draft question is on this assessment. Activate it on its skill page, or take it off the assessment.";
  }
  if (error.message.includes("a random block asks for more questions than its skill has")) {
    return "A random block asks for more questions than its skill has. Lower its number, or add questions to the skill.";
  }
  if (/students have started this (test|assessment), so its questions/.test(error.message)) {
    return "Students have started this assessment, so its questions, time limit and shuffles can't change.";
  }
  if (error.message.includes("that skill isn't available")) return "That skill can't be used here.";
  // Practice page (step 9): the grade lock is checked against Due and the opening time.
  if (error.message.includes("assignments_lock_after_due")) return LOCK_AFTER_DUE;
  if (error.message.includes("assignments_lock_after_open")) return LOCK_AFTER_OPEN;
  if (error.message.startsWith("mastery_lab: ")) {
    const text = error.message.slice("mastery_lab: ".length);
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
  }
  return "Something went wrong. Please try again.";
}
