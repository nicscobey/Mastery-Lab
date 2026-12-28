// Database errors (messages start with "mastery_lab:", design §7) turned into
// sentences a teacher or student can act on. The one place this happens:
// every action uses explain() or saveError(), so nobody sees the database's
// own words, or a message that doesn't say what to do.
// lib/test/plain-errors.test.ts checks every message in the migrations.

export type DbError = { code?: string; message: string };

/** Nothing came back, or an error nobody planned for. */
export const TRY_AGAIN = "That didn't go through. Check your connection, then try again.";
/** What was sent doesn't fit what's there now (an old tab, something since removed). */
export const RELOAD = "This page is out of date. Reload it, then try again.";
/** Not theirs, or gone: the database never says which. */
export const NOT_ALLOWED = "You can't do that here. It may have been removed, or you may be signed in to another account. Reload the page to check.";
export const SIGNED_OUT = "You've been signed out. Sign in again, then try again.";
export const ALREADY_ANSWERED = "You've already answered this question. Go on to the next one.";

export const BUSY = "STEMwise is busy right now. Wait a moment, then try again.";

/** Due moved past the period's Grade locks (assignments_lock_after_due). */
export const LOCK_AFTER_DUE =
  "Due can't be after Grade locks. On the practice's Periods & progress, move Grade locks later (or clear it), then change Due.";
/** Opening moved to or past the period's Grade locks (assignments_lock_after_open). */
export const LOCK_AFTER_OPEN =
  "Grade locks has to be after the practice opens. On the practice's Periods & progress, move Grade locks later (or clear it) first.";

/** Database messages that need other words on screen, by a part of the message. */
const SAY: [part: string, text: string][] = [
  // Periods and students.
  ["cannot enable the join code of an archived class", "This period is archived, so its class code can't be turned on. Reopen the period first."],
  ["class is archived", "That period is archived. Reopen it first."],
  ["unarchive the class first", "That period is archived. Reopen it first."],
  ["student is not removed", "This student is already in the period."],
  ["a teacher cannot enroll in their own class", "You teach this class, so you can't join it as a student."],
  // Skills and questions.
  ["objective is already archived", "This skill is already archived."],
  ["archived objectives cannot be added", "An archived skill can't be added. Unarchive it first."],
  ["that objective is not in this assignment", "That skill isn't in this practice anymore. Reload the page."],
  ["has no answer key", "A question has no correct answer marked. Open it and mark one."],
  ["correct_index must be", "Mark the correct answer."],
  // All that apply (K2).
  ["can't be added to a video yet", "All that apply questions can't go in a video yet. Choose a one-answer or number question."],
  ["tick at least one right answer", "Tick at least one right answer."],
  ["tick at least one box", "Tick at least one box, then check your answer."],
  ["needs its boxes ticked", RELOAD],
  ["tick the boxes for this question", RELOAD],
  ["needs one of its choices", RELOAD],
  ["must have 2-20 choices", "A question needs 2 to 20 answer choices."],
  ["a question needs 2-20 choices", "A question needs 2 to 20 answer choices."],
  ["a question needs 2 to 20 choices", "A question needs 2 to 20 answer choices."],
  ["choices cannot be blank", "Fill in every answer choice, or remove the blank ones."],
  ["choices and answer key of an issued question", "Students have already seen this question, so it can't be changed. Duplicate it and edit the copy instead."],
  ["has been issued and is frozen", "Students have already seen this question, so it can't be changed. Duplicate it and edit the copy instead."],
  ["has been issued and cannot be deleted", "Students have already seen this question, so it can't be deleted. Archive it instead."],
  // A unit that's hidden or not yet at its date (U1).
  ["your teacher hasn't opened this yet", "Your teacher hasn't opened this yet. Check back later."],
  // Practice.
  ["only draft, non-archived reviews can be published", "This practice is already published, or it's archived. Reload the page to see."],
  ["review cannot be unarchived", "This practice can't be unarchived yet: each of its skills needs at least 10 active questions."],
  ["review is already archived", "This practice is already archived."],
  ["review is not archived", "This practice isn't archived."],
  ["review is not published", "This practice isn't published."],
  ["review is archived", "This practice is archived. Unarchive it first."],
  ["assignment is already archived", "This practice is already closed in that period."],
  ["assignment is not archived", "This practice isn't closed in that period."],
  ["assignment is not live", "This practice is closed in that period. Reopen it there first."],
  ["deadlines can only be extended on live assignments", "This practice is closed in that period. Reopen it there first."],
  ["formative assignments have no deadline extensions", "Ungraded practice has no deadline to extend."],
  ["only live formative assignments have an editable due date", "Only ungraded practice that's still open can change its due date here."],
  ["graded assignments require a due date", "Graded practice needs a due date."],
  ["deadlines can only be extended", "The new deadline must be later than the current one."],
  ["graded deadline changes only through", "Graded practice can't change its due date here. Extend the deadline instead."],
  // Grades.
  ["an internal reason is required", "Say why you're changing the grade."],
  ["only the class teacher can", "Only this class's teacher can do that."],
  ["results are finalized by the class teacher", "Only this class's teacher can finalize grades."],
  // Labs and assessments.
  ["read the questions picked from the library", "Read the questions we picked first. Open it, and choose “The questions look good”. Then you can assign it."],
  ["that test isn't a draft anymore", "That draft was assigned or archived since this page loaded. Reload the page, then pick where the questions go again."],
  ["an open date and graded or not are required", "Choose when it opens, and whether it's graded."],
  ["this lab assignment is archived", "This lab is archived in that period."],
  ["that assignment is a different lab", "That link is for a different lab. Open the lab from your class page."],
  ["type, time limit and shuffles are required", RELOAD],
  ["the time limit is 1 to 300 minutes", "The time limit is 1 to 300 minutes."],
  ["you've moved past that question", "You've moved past that question, so its answer can't change."],
  // The school calendar.
  ["a school year like 2026-27", "Enter a school year like 2026-27."],
  ["weekdays are 1", RELOAD],
  // Students practicing.
  ["this practice has closed", "This practice has closed: its grade lock has passed."],
  ["practice is not available", "This practice isn't open right now."],
  ["already been answered", ALREADY_ANSWERED],
  ["was voided", "You left the practice while this question was on screen, so it won't count. Go on to the next one."],
  ["no questions to practice", "There aren't any questions to practice right now. Ask your teacher."],
  ["attempt has ended", "This practice session has ended. Start a new one from the practice's page."],
  ["attempt has already ended", "This practice session has ended. Start a new one from the practice's page."],
  ["a finished attempt cannot change", "This practice session has ended. Start a new one from the practice's page."],
  // Taking an assignment back (Undo, Unassign).
  ["a student has started this in that period", "A student has already started this, so it can't be taken back. Archive it for that period instead: students stop seeing it, and their work is kept."],
  ["the test student has started this in that period", "The Test student has started this. Reset the Test student on the Students tab, then try again."],
  ["a student there has a grade for this", "A student there already has a grade, a note or an excuse for this, so it can't be taken back. Archive it for that period instead: their grades are kept."],
  ["this period has changes that would be lost", "Something has been changed for that period or a student there since it was assigned, so it can't be taken back. Archive it for that period instead."],
  // School years, making and copying classes (20271015120000 to 20271018120000).
  ["this class is closed", "This class is closed, so nothing in it can change. Your school's admin can open it again."],
  ["that class is closed", "That class is closed, so nothing in it can change. Your school's admin can open it again."],
  ["the teacher has not said their grades are ready", "Its teacher hasn't said their grades are ready yet."],
  ["that school year hasn't started", "That school year hasn't started, so it can't close yet."],
  ["close every semester first", "Close every semester first, so no student is left without a grade."],
  ["choose a teacher", "Choose one of the school's teachers."],
  ["that class already has a teacher", "That class already has a teacher. Reload the page to see."],
  ["students have started the copied work", "Students have started the copied work, so the copy can't be undone. You can hide or remove things one at a time."],
  ["you've added things to the copied units", "You've added things to the copied units. Move or remove them first, then undo the copy."],
  ["something copied is being used", "Something that was copied is being used now, so the copy can't be undone. You can remove things one at a time."],
  ["the class is open, so its grades update by themselves", "This class is open again, so its grades update by themselves. Change the score instead."],
  // Invitations.
  ["already a teacher", "Your account already has teacher access."],
  ["that family link is already gone", "That observer was already removed. Reload the page."],
  ["invitation not found or no longer open", "That invitation isn't open anymore. Reload the page."],
];

/** Words only a developer would know: the message is about what the page sent, so a reload is what helps. */
const FOR_DEVELOPERS =
  /objective|assignment|\breviews?\b|\bissued\b|frozen|immutable|invariant|snapshot|append-only|master|formative|enroll|\b(objective|sheet|tab) ids?\b|\bnull\b|\barray\b|\bobject\b|must be (true|a list)|are required|\binvalid\b|\bunknown\b|_|\(\)|\brole\b|permitted|\bjob\b|\bevents? (must|detail|kind|%|\d)|\blab events?\b|test-panel|identity|not found|authentication|\bcolumn\b|\brows\b|never deleted|live message|message not sent|(deadline|attempt) only moves|expires|no such|clashes|violates/i;

/** What the database said, in plain words; null if it's nothing it meant to say (a lost connection, a bug). */
export function describe(error: DbError): string | null {
  if (/authentication required|JWT expired/.test(error.message) || error.code === "PGRST301" || error.code === "PGRST303") return SIGNED_OUT;
  // Said on purpose, though it's about who's asking: there's someone to go to.
  if (error.message.includes("your school's admin")) return "Your school's admin makes the classes and chooses their year. Ask them to add or change it.";
  if (error.code === "42501") return NOT_ALLOWED;
  // A colleague's reading of a lab's proof (save_lab_reading): trying again wouldn't help.
  if (error.message.includes("someone else read this")) return "Someone else already read this proof, so yours wasn't saved. Reload the page to see their points and note. Copy your note first if you want to keep it.";
  // Ran out of time, or two saves at once.
  if (["57014", "40001", "40P01", "55P03"].includes(error.code ?? "") || error.message.includes("pool changed concurrently")) return BUSY;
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
  // K5: shared passages.
  if (error.message.includes("a passage needs a title")) return "Give the passage a title (up to 200 characters). Only you see it.";
  if (error.message.includes("a passage needs some text")) return "Write the passage first: it needs some text.";
  if (error.message.includes("that passage is in another skill")) return "That passage is in another skill. Pick one of this skill's passages.";
  if (error.message.includes("students have answered questions about this passage")) {
    return "Students have answered questions about this passage, so it stays. Move the questions you haven't given yet out of it instead.";
  }
  if (error.message.includes("has been given to students and is frozen")) {
    return "Students have just been given this passage, so its text can't change here. Reload the page and save again: your change will go into a new version.";
  }
  if (error.message.includes("a passage stays in its skill")) return "A passage stays in its skill. Make a new passage in the other skill instead.";
  if (error.message.includes("keeps its passage")) {
    return "Students have already seen this question with its passage, so it stays with it. Duplicate the question to use another passage.";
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
    return "Students have started this graded practice, so it can be closed only after every deadline, including extensions, has passed.";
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
  if (error.message.includes("a random block can't be made from whole passage groups")) {
    return "A random block can't be made from whole passage groups. Change how many it draws, or add questions that don't use a passage to its skill.";
  }
  if (/students have started this (test|assessment), so its questions/.test(error.message)) {
    return "Students have started this assessment, so its questions, time limit and shuffles can't change.";
  }
  if (error.message.includes("that skill isn't available")) return "That skill can't be used here.";
  // Practice page (step 9): the grade lock is checked against Due and the opening time.
  if (error.message.includes("assignments_lock_after_due")) return LOCK_AFTER_DUE;
  if (error.message.includes("assignments_lock_after_open")) return LOCK_AFTER_OPEN;
  for (const [part, text] of SAY) if (error.message.includes(part)) return text;
  const own = /^mastery_lab: (.+)$/.exec(error.message)?.[1];
  if (own === undefined) return null;
  if (FOR_DEVELOPERS.test(own)) return RELOAD;
  // "Test" is a kind of assessment; on screen it's an assessment.
  // The Test student is a name, and keeps it.
  const text = own.replace(/\bthe test student\b/g, "the Test student").replace(/\b(this|the) test\b/g, "$1 assessment");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** Turns a database error into something a teacher or student can act on. */
export const explain = (error: DbError): string => describe(error) ?? TRY_AGAIN;

/**
 * For pages that save as you type. `retry: false`: the value didn't pass a
 * check, so saving it again won't help.
 */
export function saveError(error: DbError): { error: string; retry: boolean } {
  const text = describe(error);
  if (text === null || text === BUSY) return { error: text ?? "Couldn't save. Check your connection.", retry: true };
  return { error: text, retry: false };
}
