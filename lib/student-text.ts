// Every place a teacher writes something students read, and how it's typed
// (docs/resources-design.md §1a; the self-review rule in docs/how-we-work.md).
// Rich text sits in a *_html column beside a plain one, written through the
// one editor at the level here. A few stay plain on purpose; each says why.
// lib/test/student-text.test.ts checks this list against the migrations, so a
// new *_html column has to be added here (with its level) to pass.

import type { RichLevel } from "@/lib/rich-text-levels";

export type StudentText =
  | { table: string; column: string; rich: RichLevel; where: string }
  | { table: string; column: string; rich: null; where: string; why: string };

export const STUDENT_TEXT: readonly StudentText[] = [
  { table: "assessments", column: "instructions_html", rich: "full", where: "Assessment settings: Instructions" },
  { table: "reviews", column: "instructions_html", rich: "full", where: "Practice settings: Instructions" },
  { table: "hand_ins", column: "instructions_html", rich: "full", where: "Hand-in: Instructions" },
  { table: "resources", column: "body_html", rich: "full", where: "Resource page: the resource itself" },
  { table: "course_syllabi", column: "body_html", rich: "full", where: "Syllabus page: the syllabus itself" },
  { table: "note_slides", column: "body_html", rich: "full", where: "Notes: a slide, and the answer key" },
  { table: "note_slides", column: "blank_html", rich: "full", where: "Notes: the handout, its words to fill in taken out" },
  { table: "note_slides", column: "answer_html", rich: "full", where: "Notes: a question's answer, on the answer key" },
  { table: "class_posts", column: "body_html", rich: "full", where: "New class news: Message" },
  { table: "unit_notes", column: "body_html", rich: "short", where: "Units list: a Text entry (a short note in the list)" },
  { table: "units", column: "overview_html", rich: "full", where: "Units list: the unit's overview, under its title" },
  { table: "teacher_contacts", column: "note_html", rich: "short", where: "Class Overview: the short note under the teacher's contact details" },
  { table: "questions", column: "prompt_html", rich: "question", where: "Question bank and test builder: Question" },
  { table: "question_passages", column: "body_html", rich: "question", where: "Skill page: a shared passage" },
  { table: "question_choices", column: "body_html", rich: "short", where: "Question bank and test builder: each choice" },
  { table: "question_answer_keys", column: "explanation_html", rich: "question", where: "Question bank and test builder: Explanation" },
  { table: "video_questions", column: "prompt_html", rich: "question", where: "Unit video: Question" },
  { table: "video_question_choices", column: "body_html", rich: "short", where: "Unit video: each choice" },
  { table: "video_questions", column: "feedback_html", rich: "question", where: "Unit video: Feedback after a wrong answer" },
  {
    table: "grade_overrides",
    column: "student_explanation_html",
    rich: "short",
    where: "Gradebook: the note a student sees with a changed score (the column is ready; the editor comes with R1c)",
  },
  {
    table: "question_number_keys",
    column: "spec",
    rich: null,
    where: "Number answers: the unit and the right answers",
    why: "Compared with what students type, so it has to stay plain.",
  },
  {
    table: "videos",
    column: "note",
    rich: null,
    where: "Unit video: the note under the video",
    why: "A one-line note shown as plain text; moves to the editor with resources (R2) if teachers want more.",
  },
  {
    table: "course_dates",
    column: "note",
    rich: null,
    where: "Class Overview: an added date's note",
    why: "A few words on the date's own line (\"Wear closed-toe shoes\"), beside its title.",
  },
];
