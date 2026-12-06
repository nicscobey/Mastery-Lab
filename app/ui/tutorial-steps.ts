// The guided tours' text. Each step points at an element with a matching
// data-tour attribute; if it isn't on screen, the popup is centered instead.

export type TourStep = { target: string; title: string; body: string };

export const STUDENT_HOME_TOUR: TourStep[] = [
  {
    target: "nav-dashboard",
    title: "Your dashboard",
    body: "This is your home page. Come back here any time to see your assignments and progress.",
  },
  {
    target: "my-assignments",
    title: "Your assignments",
    body: "Click an assignment to practice it. The bar shows how much of it you've mastered.",
  },
  {
    target: "my-classes",
    title: "Your classes",
    body: "Click a class to see all of its assignments.",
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

export const TEACHER_HOME_TOUR: TourStep[] = [
  {
    target: "nav-dashboard",
    title: "Your dashboard",
    body: "Reviews in progress, how each class is doing, and students on watch all appear here.",
  },
  {
    target: "nav-my-classes",
    title: "Classes",
    body: "Create a class, then share its join code with students. Click the code to copy it.",
  },
  {
    target: "nav-question-bank",
    title: "Question Bank",
    body: "Write questions or import them from Canvas. An objective needs at least 10 active questions before it can be used.",
  },
  {
    target: "nav-reviews",
    title: "Reviews",
    body: "Combine objectives into a review, try it as a student, publish it, then add it to your classes.",
  },
  {
    target: "create-review",
    title: "Create a review",
    body: "A shortcut for when your questions are ready.",
  },
  {
    target: "nav-profile",
    title: "Your profile",
    body: "Change the name your students see, or replay this tutorial.",
  },
];
