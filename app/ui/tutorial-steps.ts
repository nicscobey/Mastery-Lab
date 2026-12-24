// The guided tours' text. Each step points at an element with a matching
// data-tour attribute; if it isn't on screen, the popup is centered instead.

import { SWAP_RULE } from "@/lib/practice-page";

export type TourStep = { target: string; title: string; body: string };

export const STUDENT_HOME_TOUR: TourStep[] = [
  {
    target: "nav-home",
    title: "Home",
    body: "This is your home page. Come back here any time to see what to work on next.",
  },
  {
    target: "continue",
    title: "Continue",
    body: "Pick up the practice you were in the middle of.",
  },
  {
    target: "my-assignments",
    title: "Homework",
    body: "Your homework from every class: past due, due today and tomorrow, then coming up. Quizzes and tests in the next 3 days are in their own box above.",
  },
  {
    target: "my-classes",
    title: "My classes",
    body: "Open a class to see its units, your assignments and your skills.",
  },
  {
    target: "join-class",
    title: "Join a class",
    body: "Enter the 8-character code from your teacher to join their class.",
  },
  {
    target: "nav-profile",
    title: "Your profile",
    body: "Change the name your teachers see, or replay this tutorial.",
  },
];

export const STUDENT_PRACTICE_TOUR: TourStep[] = [
  {
    target: "enter-fullscreen",
    title: "Practice in full screen",
    body: "Practice runs in full screen. If you switch tabs, open another window or leave full screen while a question is showing, that question won't count, and your teacher will be notified.",
  },
  {
    target: "session-tally",
    title: "This session",
    body: "See how many questions you've answered and gotten right so far.",
  },
  {
    target: "end-session",
    title: "End session",
    body: "Click End session when you're done. Every answer is saved as you go, so you can stop any time.",
  },
];

/** The same tour where full screen isn't required. */
export const STUDENT_PRACTICE_TOUR_OPEN: TourStep[] = [
  {
    target: "enter-fullscreen",
    title: "Start practicing",
    body: SWAP_RULE,
  },
  ...STUDENT_PRACTICE_TOUR.slice(1),
];

export const TEACHER_HOME_TOUR: TourStep[] = [
  {
    target: "nav-home",
    title: "Home",
    body: "Quizzes happening now, today's periods, work to grade and students who need attention all appear here. Dismiss takes something off until it changes.",
  },
  {
    target: "nav-my-classes",
    title: "Your classes",
    body: "Create a class with a period for each group you teach, then share each period's join code with its students.",
  },
  {
    target: "nav-my-classes",
    title: "Inside a class",
    body: "Open a class and go to Units. Add skills there (write questions or import them from Canvas; a skill needs 10 active questions), then build practice from those skills and assign it to periods.",
  },
  {
    target: "create-review",
    title: "New practice",
    body: "A shortcut for when your questions are ready.",
  },
  {
    target: "nav-profile",
    title: "Your profile",
    body: "Change the name your students see, or replay this tutorial.",
  },
];
