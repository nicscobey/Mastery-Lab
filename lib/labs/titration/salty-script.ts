import type { Interjection, LabSnapshot, Line, Script, Step } from "./guide";
import { atEndpoint, fmt, freshFlask, pastEquivalence, titreOf, trialRow } from "./guide";

// Salty's guided-mode script (DRAFT for the teacher and PM to edit).
//
// Writing tips: keep each line to one or two short sentences; one idea per
// line; say what to do and why. `mood` sets his face, `gesture` his arms,
// `at` where he points or looks. Lines can use the lab's numbers (for
// example the rough titre) by being functions of the snapshot.
//
// Trials in the results table: trial 1 is the Rough column, trials 2–4 are
// columns 1–3.

const ROUGH = 1;
const ACCURATE = [2, 3, 4];
const label = (trial: number) => (trial === ROUGH ? "rough trial" : `trial ${trial - 1}`);
const recorded = (s: LabSnapshot, trial: number, field: "initialReadingML" | "finalReadingML") => trialRow(s, trial)?.[field] != null;
const roughTitre = (s: LabSnapshot) => titreOf(s, ROUGH);

/** Getting a trial ready: fresh flask and full burette (not for the first trial), initial reading, indicator. */
function setUp(trial: number): Step[] {
  const first = trial === ROUGH;
  const steps: Step[] = [];
  if (!first) {
    steps.push({
      id: `fresh-${trial}`,
      say: [{ text: "Each accurate trial starts with a fresh 25.00 mL sample and a refilled burette.", mood: "focused", at: "flask" }],
      task: {
        label: "Click New trial for a fresh flask and a refilled burette",
        highlight: "new-trial",
        done: (s) => freshFlask(s) && s.readingML === 0,
      },
    });
  }
  steps.push(
    {
      id: `initial-${trial}`,
      say: first
        ? [
            { text: "Before any NaOH goes in, record where the burette starts.", mood: "focused", at: "burette" },
            {
              text: "Read the bottom of the curved surface, the meniscus, with your eye level with it. Burettes read from the top down, to two decimal places.",
              mood: "focused",
              gesture: "point",
              at: "burette",
            },
            { text: "The last digit is always 0 or 5, because the scale has a line every 0.10 mL and you can judge halfway.", mood: "confident", at: "burette" },
          ]
        : [{ text: `Record the initial reading for ${label(trial)}.`, mood: "focused", at: "computer" }],
      task: {
        label: first ? "Look closely at the burette, then record the initial reading on the computer" : "Record the initial reading on the computer",
        highlight: "view-monitor",
        done: (s) => recorded(s, trial, "initialReadingML"),
      },
      then: first ? [{ text: "Good. On the computer, Record copies the current reading into the cell you've selected.", mood: "happy", at: "computer" }] : undefined,
    },
    {
      id: `indicator-${trial}`,
      say: first
        ? [
            { text: "Next, the indicator. We'll use phenolphthalein.", mood: "happy", gesture: "point", at: "indicator" },
            { text: "It's colorless in acid and turns pink as soon as the solution is just past neutral, so that pink is our signal to stop.", mood: "confident", at: "flask" },
          ]
        : [{ text: "Two drops of phenolphthalein, please.", mood: "happy", at: "indicator" }],
      task: {
        label: "Back at the bench, click the phenolphthalein dropper bottle",
        highlight: "view-overview",
        at: "indicator",
        done: (s) => s.indicator === "phenolphthalein",
      },
    },
  );
  return steps;
}

/** Running a trial to the endpoint, then recording and calculating. */
function run(trial: number): Step[] {
  const rough = trial === ROUGH;
  const first = trial === ACCURATE[0];
  return [
    {
      id: `titrate-${trial}`,
      say: rough
        ? [
            { text: "This first run is a rough trial: a quick estimate of where the endpoint is.", mood: "confident", at: "student" },
            { text: "Open the stopcock to a steady stream, and hold to swirl while it runs so the base mixes in.", mood: "focused", gesture: "point", at: "stopcock" },
            { text: "The moment the whole flask stays pink, close the stopcock.", mood: "focused", at: "flask" },
          ]
        : first
          ? [
              {
                text: (s) => {
                  const r = roughTitre(s);
                  return r === null
                    ? "Now an accurate trial. Add NaOH quickly at first, then slow to drops as you get close."
                    : `Your rough titre was ${fmt(r)} mL. Run in quickly to about ${fmt(Math.max(0, r - 1))} mL added, then switch to single drops.`;
                },
                mood: "focused",
                at: "burette",
              },
              { text: "Swirl after every drop. Stop at the first drop that turns the whole flask pink.", mood: "focused", gesture: "point", at: "flask" },
            ]
          : [{ text: "Same technique: fast at first, then drop by drop near the endpoint, swirling as you go.", mood: "confident", at: "burette" }],
      task: {
        label: rough ? "Run to the first lasting pink, then close the stopcock" : "Titrate to the endpoint, drop by drop at the end, then close the stopcock",
        highlight: "stopcock",
        at: "flask",
        done: (s) => atEndpoint(s) && !s.stopcockOpen,
      },
      then: [
        {
          text: (s) => {
            const over = pastEquivalence(s);
            if (rough) return over > 0.5 ? "There's the pink. We went well past it, which is fine for a rough trial." : "There's the pink, nicely done for a rough trial.";
            if (over <= 0.05 + 1e-9) return "Spot on. That's the endpoint to the drop!";
            if (over <= 0.15 + 1e-9) return "Close! Just a drop or two past the endpoint.";
            return `That's about ${fmt(over)} mL past the endpoint. Next time, slow to single drops sooner.`;
          },
          mood: rough ? "happy" : "excited",
          gesture: rough ? "thumbs" : "cheer",
          at: "flask",
        },
      ],
    },
    {
      id: `final-${trial}`,
      say: [{ text: "Now record the final reading, the same way as before.", mood: "focused", at: "burette" }],
      task: {
        label: "Record the final reading on the computer",
        highlight: "view-monitor",
        done: (s) => recorded(s, trial, "finalReadingML"),
      },
    },
    {
      id: `calculate-${trial}`,
      say: [{ text: "Then press Calculate to get the titre: the final reading minus the initial reading.", mood: "confident", at: "computer" }],
      task: {
        label: "Press Calculate",
        highlight: "view-monitor",
        done: (s) => s.calculated.includes(trial),
      },
      then: [
        {
          text: (s) => {
            const t = titreOf(s, trial);
            if (t === null) return "Titre calculated.";
            if (rough) return `Your rough titre is ${fmt(t)} mL. Now we know roughly where the endpoint is.`;
            return `${label(trial)[0].toUpperCase()}${label(trial).slice(1)}: ${fmt(t)} mL.`;
          },
          mood: "happy",
          at: "computer",
        },
      ],
    },
  ];
}

const steps: Step[] = [
  {
    id: "welcome",
    say: [
      { text: "Hey, welcome to the lab! I'm Salty, and I'll be your lab partner today.", mood: "happy", gesture: "wave", at: "student" },
      {
        text: "Your job: find the concentration of an unknown hydrochloric acid by titrating it with 0.100 M sodium hydroxide.",
        mood: "confident",
        at: "student",
      },
      { text: "Drag to look around, and use the buttons at the top to look closely at the burette, the flask and the computer.", mood: "happy", at: "student" },
    ],
  },
  {
    id: "goggles",
    say: [{ text: "Safety first. Your gloves are already on; now grab the goggles on the bench.", mood: "focused", gesture: "point", at: "goggles" }],
    task: { label: "Click the safety goggles on the bench", at: "goggles", done: (s) => s.goggles },
    then: [{ text: "Looking sharp. Eyes protected!", mood: "happy", gesture: "thumbs", at: "student" }],
  },
  {
    id: "tour",
    say: [
      { text: "Here's the setup. The burette holds the 0.100 M NaOH.", mood: "confident", gesture: "point", at: "burette" },
      { text: "The flask holds exactly 25.00 mL of the unknown HCl, measured with a pipette.", mood: "confident", gesture: "point", at: "flask" },
      { text: "The stopcock at the bottom of the burette controls the flow: turn it a little for drops, more for a stream.", mood: "focused", at: "stopcock" },
    ],
    task: { label: "Click Burette to take a close look", highlight: "view-burette", done: (s) => s.view === "burette" },
  },
  ...setUp(ROUGH),
  ...run(ROUGH),
  ...ACCURATE.flatMap((trial) => [...setUp(trial), ...run(trial)]),
  {
    id: "wrap-up",
    say: [
      {
        text: (s) => {
          const titres = ACCURATE.map((t) => titreOf(s, t)).filter((t): t is number => t !== null);
          return titres.length ? `Your accurate titres: ${titres.map(fmt).join(", ")} mL.` : "That's all three accurate trials.";
        },
        mood: "excited",
        gesture: "cheer",
        at: "student",
      },
      { text: "Good results agree within 0.10 mL. Average the ones that agree.", mood: "confident", at: "computer" },
      {
        text: "Then moles of NaOH = 0.100 × your average titre in liters. They react 1 : 1, so that's also the moles of HCl in 25.00 mL.",
        mood: "thinking",
        gesture: "think",
        at: "student",
      },
      { text: "Divide by 0.02500 L, and you've got the concentration of the unknown. Great work today!", mood: "excited", gesture: "cheer", at: "student" },
    ],
  },
];

const interjections: Interjection[] = [
  {
    id: "no-goggles-stopcock",
    when: (s) => s.stopcockOpen && !s.goggles,
    say: [{ text: "Whoa, goggles first! Splashes of NaOH are bad news for eyes.", mood: "worried", gesture: "scratch", at: "goggles" }],
  },
  {
    id: "no-indicator",
    when: (s) => s.stopcockOpen && s.indicator === null && s.landedML > 0.5,
    once: false,
    say: [{ text: "Hold on: there's no indicator in the flask, so we won't see the endpoint. Close the stopcock and add phenolphthalein.", mood: "worried", gesture: "scratch", at: "indicator" }],
  },
  {
    id: "way-past",
    when: (s) => pastEquivalence(s) > 2 && s.stopcockOpen,
    say: [{ text: "It's been pink for a while. Close the stopcock!", mood: "worried", gesture: "point", at: "stopcock" }],
  },
  {
    id: "stream-near-end",
    during: ACCURATE.map((t) => `titrate-${t}`),
    once: false,
    when: (s) => s.stopcockOpen && pastEquivalence(s) > -0.6 && pastEquivalence(s) < 0,
    say: [{ text: "You're getting close. Slow down to single drops now.", mood: "focused", at: "stopcock" }],
  },
];

export const SALTY_SCRIPT: Script = { steps, interjections };

// Reactions to things the student does in the lab that aren't in the snapshot.

/** Guided mode uses phenolphthalein only. */
export const WRONG_INDICATOR: Line[] = [
  {
    text: "Let's stick with phenolphthalein for this one. Its change from colorless to pink is the easiest to see. It's the bottle on the left.",
    mood: "thinking",
    gesture: "point",
    at: "indicator",
  },
];

/** The flask already has indicator in it. */
export const INDICATOR_ALREADY_IN: Line[] = [
  { text: "This flask already has its indicator. Two drops is plenty; more can blur the endpoint.", mood: "focused", at: "flask" },
];

/** A short name for where the student is in the lab, from the step id. */
export function stageOf(stepId: string | undefined): string {
  if (!stepId) return "All done";
  if (stepId === "welcome" || stepId === "goggles" || stepId === "tour") return "Getting started";
  if (stepId === "wrap-up") return "Wrapping up";
  const trial = Number(stepId.split("-")[1]);
  return trial === ROUGH ? "Rough trial" : `Trial ${trial - 1}`;
}
