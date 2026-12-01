// Database errors (messages start with "mastery_lab:", design §7) turned into
// sentences a teacher can act on.

export type DbError = { code?: string; message: string };

/** Turns a database error into something a teacher can act on. */
export function explain(error: DbError): string {
  if (error.code === "42501") return "You don't have permission to do that.";
  if (error.message.includes("pool invariant P")) {
    return "This would leave a live assignment with fewer than 10 active questions on this objective. Add or activate another question first.";
  }
  if (error.message.includes("used by a live assignment")) {
    return "This objective is used by a live assignment, so it can't be archived.";
  }
  if (error.message.includes("used by a published review")) {
    return "This objective is used by a published review, so it can't be archived.";
  }
  if (error.message.includes("objective is archived")) {
    return "This objective is archived. Unarchive it first.";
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
      ? "Add at least one objective before publishing."
      : "Every objective in a published review needs at least 10 active questions and can't be archived.";
  }
  if (error.message.includes("already assigned to this class")) {
    return "This review is already assigned to that class. Duplicate the review to assign it again, for example as a retake.";
  }
  if (error.message.includes("only published, non-archived reviews can be assigned")) {
    return "Publish the review before assigning it.";
  }
  if (error.message.includes("are archived or have fewer than 10 active questions")) {
    return "Every objective needs at least 10 active questions and can't be archived.";
  }
  if (error.message.includes("settings are locked after the first attempt")) {
    return "Students have started practicing, so the opening time can no longer change.";
  }
  if (error.message.includes("due_after_open") || error.message.includes("assignments_due_after_open")) {
    return "The due date must be after the opening time.";
  }
  if (error.message.includes("assignment_has_history")) {
    return "This assignment has history (practice, grades or deadline changes), so it can't be deleted. Archive it instead.";
  }
  if (error.message.includes("can be archived only after every effective deadline")) {
    return "A graded assignment can be archived only after every deadline, including extensions, has passed.";
  }
  if (error.message.includes("must be later than the current one")) {
    return "The new deadline must be later than the current one.";
  }
  if (error.message.includes("after any result is finalized")) {
    return "Grades have already been finalized for this assignment, so the class deadline can't change.";
  }
  if (error.message.includes("only gain objectives before any student has practiced")) {
    return "Students have already practiced this graded assignment, so its objectives can't change. Duplicate the review and assign the copy instead.";
  }
  if (error.message.includes("only be removed before any student has practiced")) {
    return "Students have already practiced this assignment, so objectives can't be removed.";
  }
  if (error.message.includes("already in this assignment")) {
    return "That objective is already in this assignment.";
  }
  if (error.message.includes("needs at least one objective")) {
    return "An assignment needs at least one objective.";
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
    return "That student isn't in the class anymore.";
  }
  if (error.message.includes("only finalized results can be overridden")) {
    return "Finalize this student's grade before adjusting it.";
  }
  if (error.message.includes("not flagged for review")) {
    return "This grade isn't flagged for review.";
  }
  if (error.message.includes("formative assignments are never finalized")) {
    return "Practice assignments don't have grades.";
  }
  if (error.message.startsWith("mastery_lab: ")) {
    const text = error.message.slice("mastery_lab: ".length);
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
  }
  return "Something went wrong. Please try again.";
}
