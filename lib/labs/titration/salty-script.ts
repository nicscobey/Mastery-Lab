import type { Briefing, Interjection, LabSnapshot, Line, Script, Step } from "./guide";
import type { Question } from "./scoring";
import { BRIEFING_STEP, atEndpoint, briefingStep, fmt, freshFlask, pastEquivalence, titreOf, trialRow } from "./guide";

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

/**
 * Getting a trial ready. The rough trial is set up by hand: fill the
 * burette, run a little out into the waste beaker so the meniscus is on the
 * scale (and the tip is full), record the initial reading, then pipette the
 * acid into the flask. Later trials start from New trial (a fresh sample and
 * a refilled burette, done for the student to save time). Then the indicator.
 */
function setUp(trial: number): Step[] {
  const first = trial === ROUGH;
  const steps: Step[] = [];
  if (first) {
    steps.push(
      {
        id: `fill-${trial}`,
        say: [
          { text: "First, the burette. It's empty, so let's fill it with the 0.100 M NaOH.", mood: "focused", gesture: "point", at: "burette" },
          { text: "Click the NaOH bottle. You'll pour it in through a small funnel, to just above the 0.00 line.", mood: "focused", gesture: "point", at: "naoh" },
        ],
        task: { label: "Click the 0.100 M NaOH bottle to fill the burette", at: "naoh", done: (s) => s.buretteFilled },
        then: [{ text: "Filled. The meniscus is above the scale, so we can't read it yet.", mood: "happy", at: "burette" }],
      },
      {
        id: `drain-${trial}`,
        say: [
          {
            text: "Open the stopcock and let a little run into the waste beaker, until the meniscus is on the scale. That also fills the tip below the stopcock, so no air bubble spoils a reading.",
            mood: "focused",
            gesture: "point",
            at: "stopcock",
          },
          { text: "It doesn't have to stop at exactly 0.00. We'll record wherever it is.", mood: "confident", at: "burette" },
        ],
        task: {
          label: (s) => (s.stopcockOpen && s.readingML >= 0 ? "Close the stopcock" : "Open the stopcock a little to bring the meniscus down onto the scale, then close it"),
          highlight: "stopcock",
          at: "stopcock",
          done: (s) => s.buretteFilled && s.readingML >= 0 && !s.stopcockOpen,
        },
      },
    );
  }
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
    ...reading(
      trial,
      "initialReadingML",
      first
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
        : [{ text: `Before any NaOH goes in, read where the burette starts for ${label(trial)}.`, mood: "focused", at: "burette" }],
      first ? [{ text: "That's right. Every reading goes in the same way: read it at eye level, then type it in.", mood: "happy", gesture: "thumbs", at: "computer" }] : undefined,
    ),
  );
  if (first) {
    steps.push({
      id: `sample-${trial}`,
      say: [
        { text: "Now the acid. Click the unknown HCl bottle: you'll use a pipette to measure exactly 25.00 mL into the flask.", mood: "focused", gesture: "point", at: "hcl" },
        { text: "Then the flask goes under the burette, and the waste beaker comes out.", mood: "confident", at: "flask" },
      ],
      task: { label: "Click the unknown HCl bottle to pipette 25.00 mL into the flask", at: "hcl", done: (s) => s.sampleIn },
      then: [{ text: "25.00 mL of unknown acid, right under the burette.", mood: "happy", at: "flask" }],
      // A restarted rough trial already has its fresh sample.
      skip: (s) => s.sampleIn,
    });
  }
  steps.push(
    {
      id: `indicator-${trial}`,
      say: first
        ? [
            { text: "Next, the indicator. We'll use phenolphthalein.", mood: "happy", gesture: "point", at: "indicator" },
            { text: "It's colorless in acid and turns pink as soon as the solution is just past neutral, so that pink is our signal to stop.", mood: "confident", at: "flask" },
          ]
        : [{ text: "Two drops of phenolphthalein, please.", mood: "happy", at: "indicator" }],
      task: {
        label: (s) =>
          s.view === "indicators" ? "Click the phenolphthalein bottle (the arrow shows which)" : "At the bench, click the indicator bottles for a closer look, then click phenolphthalein",
        highlight: "view-overview",
        at: "indicator",
        done: (s) => s.indicator === "phenolphthalein",
      },
    },
  );
  return steps;
}

/** The step ids for a burette reading: looking at it closely, then typing it on the computer. */
export const LOOK_STEP = { initialReadingML: (trial: number) => `look-${trial}`, finalReadingML: (trial: number) => `lookfinal-${trial}` } as const;
export const RECORD_STEP = { initialReadingML: (trial: number) => `initial-${trial}`, finalReadingML: (trial: number) => `final-${trial}` } as const;

/**
 * Every burette reading is two steps, so the arrow never jumps ahead: first
 * the burette (its close-up), where Salty explains what to read; then, once
 * the student has looked, the computer. Already in the burette close-up, or
 * the reading already recorded: the look is done.
 */
function reading(trial: number, field: "initialReadingML" | "finalReadingML", say: Line[], then?: Line[]): Step[] {
  const which = field === "initialReadingML" ? "initial" : "final";
  return [
    {
      id: LOOK_STEP[field](trial),
      say,
      task: {
        label: `Click the burette to read the ${which} volume at the meniscus`,
        highlight: "view-burette",
        done: (s) => s.view === "burette" || recorded(s, trial, field),
      },
    },
    {
      id: RECORD_STEP[field](trial),
      say: [],
      task: {
        label: `Type the ${which} reading on the computer`,
        highlight: "view-monitor",
        done: (s) => recorded(s, trial, field),
      },
      then,
    },
  ];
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
            { text: "Click Swirl to keep the flask swirling, then open the stopcock to a steady stream so the base mixes in as it runs.", mood: "focused", gesture: "point", at: "stopcock" },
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
    ...reading(trial, "finalReadingML", [{ text: "Now read the final volume, the same way as before: eye level with the bottom of the meniscus.", mood: "focused", at: "burette" }]),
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

/**
 * Before the procedure: the goal, why it matters, the ideas behind it (the
 * endpoint above all) and the plan. Every lab has one (see Briefing).
 */
export const BRIEFING: Briefing = {
  goal: { text: "Today's goal: find the exact concentration of an unknown hydrochloric acid, HCl.", mood: "confident", gesture: "point", at: "hcl" },
  why: [
    {
      text: "Why? Whenever someone needs to know exactly how much acid or base is in a solution, like the acid in vinegar, a medicine's dose or a swimming pool's water, a titration is how they find out.",
      mood: "happy",
    },
    {
      text: "We'll add a base we know exactly, 0.100 M sodium hydroxide, until it has just neutralized all the acid. How much base that takes tells us how much acid there was.",
      at: "naoh",
    },
  ],
  ideas: [
    {
      term: "Equivalence point",
      text: "One NaOH neutralizes one HCl. The moment we've added exactly enough NaOH for all the acid is the equivalence point.",
      mood: "thinking",
      gesture: "think",
    },
    {
      term: "Endpoint",
      text: "We can't see that moment directly, so an indicator shows it: phenolphthalein turns the flask faint pink as soon as there's a drop of base to spare. That lasting pink is the endpoint, where we stop.",
      gesture: "point",
      at: "indicator",
    },
    {
      term: "Titre",
      text: "The titre is how much NaOH it took to reach the endpoint: the final burette reading minus the starting one.",
      at: "burette",
    },
  ],
  plan: [
    {
      text: "The plan: a quick rough trial to find roughly where the endpoint is, then three careful trials. Titres that agree within 0.10 mL give an answer we can trust.",
      mood: "focused",
      at: "student",
    },
  ],
};

const steps: Step[] = [
  {
    id: "welcome",
    say: [
      { text: "Hey, welcome to the lab! I'm Salty, and I'll be your lab partner today.", mood: "happy", gesture: "wave", at: "student" },
      { text: "Drag to look around, and use the buttons at the top to look closely at the burette, the flask and the computer.", mood: "happy", at: "student" },
    ],
  },
  briefingStep(BRIEFING),
  {
    id: "goggles",
    say: [{ text: "Safety first. Your gloves are already on; now grab the goggles on the bench.", mood: "focused", gesture: "point", at: "goggles" }],
    task: { label: "Click the safety goggles on the bench", at: "goggles", done: (s) => s.goggles },
    then: [{ text: "Looking sharp. Eyes protected!", mood: "happy", gesture: "thumbs", at: "student" }],
  },
  {
    id: "tour",
    say: [
      { text: "Here's the setup. The burette will hold the 0.100 M NaOH, and you'll set it all up yourself.", mood: "confident", gesture: "point", at: "burette" },
      { text: "The flask will hold exactly 25.00 mL of the unknown HCl. Until it's ready, the beaker under the burette catches anything that runs out.", mood: "confident", gesture: "point", at: "flask" },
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
      { text: "Divide by 0.02500 L, and you've got the concentration of the unknown.", mood: "confident", at: "student" },
      { text: "Work it through on the results sheet, include your units, and answer my two questions. Then hand it in for your score. Great work today!", mood: "excited", gesture: "cheer", at: "student" },
    ],
  },
];

/** Steps before a trial's titration: NaOH shouldn't go into the flask yet. */
const SETUP_STEPS = ["welcome", BRIEFING_STEP, "goggles", "tour", ...[ROUGH, ...ACCURATE].flatMap((t) => [`fill-${t}`, `drain-${t}`, `fresh-${t}`, `look-${t}`, `initial-${t}`, `sample-${t}`, `indicator-${t}`])];

const interjections: Interjection[] = [
  // Mistakes: Salty stops to call them out, and the student puts them right before going on.
  {
    id: "no-goggles",
    urgent: true,
    // Each time the student does something with the chemicals without
    // goggles (not just the first time), so a repeat gets called out too.
    once: false,
    when: (s, b) =>
      !s.goggles &&
      ((s.stopcockOpen && !b.stopcockOpen) ||
        (s.swirling && !b.swirling) ||
        (s.indicator !== null && b.indicator === null) ||
        (s.buretteFilled && !b.buretteFilled) ||
        (s.sampleIn && !b.sampleIn) ||
        // Took them off mid-titration.
        (b.goggles && (s.stopcockOpen || s.swirling))),
    say: [
      { text: "Whoa, stop! Goggles first. Never handle chemicals without eye protection: a splash of NaOH can damage your eyes.", mood: "worried", gesture: "point", at: "goggles" },
    ],
    again: [
      [{ text: "Hey, still no goggles! Nothing else until they're on. They're right there on the bench.", mood: "worried", gesture: "point", at: "goggles" }],
      [{ text: "I can't let you keep going like that. Put the goggles on first, then we'll carry on together.", mood: "worried", gesture: "point", at: "goggles" }],
      [{ text: "Goggles! Your eyes only get one chance. Put them on before you touch anything else.", mood: "worried", gesture: "point", at: "goggles" }],
    ],
    fix: {
      label: (s) => (s.stopcockOpen ? "Close the stopcock, then put on the safety goggles from the bench" : "Put on the safety goggles from the bench"),
      at: "goggles",
      done: (s) => s.goggles && !s.stopcockOpen,
    },
    fixed: [{ text: "That's better. Goggles go on before anything else, every time.", mood: "happy", gesture: "thumbs", at: "student" }],
  },
  {
    id: "too-early",
    urgent: true,
    once: false,
    during: SETUP_STEPS,
    // Goggles on, but NaOH going into the sample before the setup is done
    // (or found already in when the goggles go on). Into the waste beaker,
    // before the sample is in, is fine: that's how the burette is set.
    when: (s, b) =>
      s.goggles &&
      s.sampleIn &&
      ((s.stopcockOpen && !b.stopcockOpen) ||
        (s.landedML > b.landedML && b.landedML === 0) ||
        (!b.goggles && (s.stopcockOpen || s.landedML > 0))),
    say: [
      {
        text: "Hold on, we're not ready for that yet! Before any NaOH goes in, we record the starting burette reading and add the indicator. Otherwise we can't measure how much we used.",
        mood: "worried",
        gesture: "scratch",
        at: "stopcock",
      },
    ],
    again: [
      [{ text: "Not yet! Let's reset first: close the stopcock and click New trial, then we'll set up properly.", mood: "worried", gesture: "point", at: "stopcock" }],
      [{ text: "Hang on, we still need a fresh start before any NaOH goes in. Stopcock closed, then New trial.", mood: "worried", gesture: "scratch", at: "stopcock" }],
    ],
    fix: {
      label: (s) =>
        !s.goggles
          ? "Put on the safety goggles from the bench"
          : s.stopcockOpen
            ? "Close the stopcock, then click New trial for a fresh flask and a refilled burette"
            : "Click New trial for a fresh flask and a refilled burette",
      highlight: "new-trial",
      done: (s) => s.goggles && !s.stopcockOpen && freshFlask(s) && s.readingML === 0,
    },
    fixed: [{ text: "Fresh start. Let's take it one step at a time.", mood: "happy", at: "student" }],
    // Its fix also needs the goggles on and the stopcock closed.
    covers: ["no-goggles"],
  },
  {
    id: "no-indicator",
    // Once the setup is done (before then, "too early" covers NaOH going in).
    during: steps.map((st) => st.id).filter((id) => !SETUP_STEPS.includes(id)),
    when: (s) => s.stopcockOpen && s.indicator === null && s.landedML > 0.5,
    relevant: (s) => s.indicator === null,
    once: false,
    say: [{ text: "Hold on: there's no indicator in the flask, so we won't see the endpoint. Close the stopcock and add phenolphthalein.", mood: "worried", gesture: "scratch", at: "indicator" }],
    // The task until it's put right, so the task box says what he just said.
    // Put right once the indicator is in, whatever the stopcock (the titration task asks to close it).
    fix: {
      label: (s) =>
        s.stopcockOpen
          ? "Close the stopcock, then add phenolphthalein"
          : s.view === "indicators"
            ? "Click the phenolphthalein bottle (the arrow shows which)"
            : "At the bench, click the indicator bottles, then click phenolphthalein",
      at: "indicator",
      done: (s) => s.indicator !== null,
    },
    fixed: [{ text: "That's better: now we'll be able to see the endpoint.", mood: "happy", gesture: "thumbs", at: "flask" }],
  },
  {
    id: "ran-out",
    // The burette ran dry mid-trial (the lab closes the stopcock): that run can't give a titre.
    urgent: true,
    once: false,
    when: (s) => s.buretteEmpty && s.sampleIn,
    say: [
      {
        text: "Uh-oh, the burette's run dry, so this trial can't give us a titre. Let's start it over: a fresh sample and a full burette.",
        mood: "worried",
        gesture: "point",
        at: "burette",
      },
    ],
    fix: { label: "Click New trial to start this trial over", highlight: "new-trial", done: (s) => !s.buretteEmpty },
  },
  {
    id: "way-past",
    // Doesn't wait for Salty to finish a line: every second the NaOH keeps going in.
    urgent: true,
    when: (s) => pastEquivalence(s) > 2 && s.stopcockOpen,
    relevant: (s) => s.stopcockOpen,
    say: [{ text: "It's been pink for a while. Close the stopcock!", mood: "worried", gesture: "point", at: "stopcock" }],
  },
  {
    id: "stream-near-end",
    during: ACCURATE.map((t) => `titrate-${t}`),
    once: false,
    when: (s) => s.stopcockOpen && pastEquivalence(s) > -0.6 && pastEquivalence(s) < 0,
    relevant: (s) => s.stopcockOpen && pastEquivalence(s) < 0,
    say: [{ text: "You're getting close. Slow down to single drops now.", mood: "focused", at: "stopcock" }],
  },
];

// Not swirling as the endpoint gets close: the base won't mix in, so the pink shows late (once a trial).
for (const trial of [ROUGH, ...ACCURATE]) {
  interjections.push({
    id: `keep-swirling-${trial}`,
    during: [`titrate-${trial}`],
    when: (s) => s.stopcockOpen && !s.swirling && pastEquivalence(s) > -1.5 && pastEquivalence(s) < 0,
    // Past the endpoint, the endpoint reaction matters more.
    relevant: (s) => s.stopcockOpen && !s.swirling && pastEquivalence(s) < 0,
    say: [{ text: "Keep the flask swirling as the base runs in, so it mixes and you see the true endpoint. Click Swirl, or press S.", mood: "focused", gesture: "point", at: "flask" }],
    // Done by swirling, or by closing the stopcock (then the titration task carries on).
    fix: { label: "Click Swirl (or press S) to keep the flask swirling", highlight: "swirl", at: "flask", done: (s) => s.swirling || !s.stopcockOpen },
    fixed: [
      {
        text: (s) => (s.swirling ? "That's it: keep it swirling as the base goes in." : "Good. Swirl as the base goes in when you open it again."),
        mood: "happy",
        at: "flask",
      },
    ],
  });
}

// Reaching the endpoint with the stopcock still open: said at once, cutting
// in on anything else (a reminder, or his opening lines if the student
// started early), because the endpoint won't wait. Once per trial, in the
// rough trial and the first accurate one only: after that, spotting the
// endpoint is the student's own skill (he still calls out running well past).
for (const trial of [ROUGH, ACCURATE[0]]) {
  interjections.push({
    id: `endpoint-${trial}`,
    during: [`titrate-${trial}`],
    urgent: true,
    when: (s) => atEndpoint(s) && s.stopcockOpen,
    relevant: (s) => s.stopcockOpen,
    say: [
      {
        text: (s) => (s.swirling ? "There's the pink, and it's staying! Close the stopcock now, and stop swirling." : "There's the pink, and it's staying! Close the stopcock now."),
        mood: "excited",
        gesture: "point",
        at: "stopcock",
      },
    ],
  });
}

// Still swirling once the stopcock is closed at the endpoint: time to stop
// (every trial: the student has already stopped the burette, so it gives
// nothing away). Dropped if they stop first.
for (const trial of [ROUGH, ...ACCURATE]) {
  interjections.push({
    id: `stop-swirling-${trial}`,
    during: [`titrate-${trial}`, `lookfinal-${trial}`, `final-${trial}`, `calculate-${trial}`],
    when: (s) => atEndpoint(s) && !s.stopcockOpen && s.swirling,
    relevant: (s) => s.swirling,
    say: [{ text: "The pink's staying, so you can stop swirling now. Click Stop swirling, or press S.", mood: "happy", gesture: "point", at: "flask" }],
    fix: { label: "Click Stop swirling (or press S)", highlight: "swirl", at: "flask", done: (s) => !s.swirling },
    fixed: [{ text: "Good. Now for the final reading.", mood: "happy", at: "burette" }],
  });
}

// Recording a trial's final reading before titrating it.
for (const trial of [ROUGH, ...ACCURATE]) {
  interjections.push({
    id: `final-too-soon-${trial}`,
    during: [`fill-${trial}`, `drain-${trial}`, `fresh-${trial}`, `look-${trial}`, `initial-${trial}`, `sample-${trial}`, `indicator-${trial}`, `titrate-${trial}`],
    when: (s) => recorded(s, trial, "finalReadingML"),
    say: [
      {
        text: "Careful: that's the final reading's cell, and we haven't finished titrating. Record the final reading after the endpoint; recording again replaces it.",
        mood: "thinking",
        at: "computer",
      },
    ],
  });
}

export const SALTY_SCRIPT: Script = { briefing: BRIEFING, steps, interjections };

/**
 * Salty's interpretation questions, asked on the results sheet at the end of
 * the guided lab (scored by scoring.ts: 5 points, split evenly). DRAFT, like
 * the rest of the script. The answer is the index of the right choice.
 */
export const SALTY_QUESTIONS: Question[] = [
  {
    id: "q-faint-pink",
    text: "Why do we stop at the first faint pink that lasts, not a deep pink?",
    choices: [
      "A deep pink means extra NaOH went in past the equivalence point, so the titre would be too big.",
      "Phenolphthalein is only accurate when it's faint.",
      "A deep pink means there's still acid left in the flask.",
    ],
    correct: 0,
  },
  {
    id: "q-overshoot",
    text: "If you'd overshot the endpoint in every trial, how would your calculated concentration compare with the true one?",
    choices: ["Too high", "Too low", "The same"],
    correct: 0,
  },
];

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

/** A typed reading that's off by more than a drop: said in turn, so a second miss gets new words. */
export const WRONG_READING: Line[][] = [
  [{ text: "Are you sure? Take another look at the meniscus, with your eye level with its bottom.", mood: "thinking", gesture: "think", at: "burette" }],
  [{ text: "Not quite. Click Burette for a close look: read the bottom of the curve, counting down from 0.00.", mood: "thinking", gesture: "point", at: "burette" }],
  [
    {
      text: "Still not it. Each numbered line is 1 mL, each small line 0.10 mL. Find the line just above the meniscus and judge the last digit as 0 or 5.",
      mood: "focused",
      gesture: "point",
      at: "burette",
    },
  ],
];

/** Reading the burette before the meniscus is on the scale. */
export const READING_OFF_SCALE: Line[] = [
  { text: "The meniscus is still above the 0.00 line, off the scale. Run a little out into the waste beaker first.", mood: "thinking", gesture: "point", at: "stopcock" },
];

/** All the replies to a typed reading: a new one replaces any not yet done. */
export const READING_REPLIES: readonly Line[] = [...WRONG_READING.flat(), ...READING_OFF_SCALE];

/** The burette already has NaOH in it. */
export const ALREADY_FILLED: Line[] = [{ text: "The burette's already filled. For a fresh start, click New trial.", mood: "focused", at: "burette" }];

/** Filling the burette with the stopcock open would pour straight through. */
export const FILL_STOPCOCK_OPEN: Line[] = [{ text: "Close the stopcock first, or the NaOH will run straight through.", mood: "worried", gesture: "point", at: "stopcock" }];

/** The flask already holds its sample. */
export const SAMPLE_ALREADY_IN: Line[] = [{ text: "The flask already has its 25.00 mL of acid. For a fresh sample, click New trial.", mood: "focused", at: "flask" }];

/** Indicator before there's anything in the flask. */
export const NO_SAMPLE_YET: Line[] = [
  { text: "The flask's still empty. Pipette the acid in first (click the unknown HCl bottle), then add the indicator.", mood: "thinking", gesture: "point", at: "hcl" },
];

/** The flask already has indicator in it. */
export const INDICATOR_ALREADY_IN: Line[] = [
  { text: "This flask already has its indicator. Two drops is plenty; more can blur the endpoint.", mood: "focused", at: "flask" },
];

/** A short name for where the student is in the lab, from the step id. */
export function stageOf(stepId: string | undefined): string {
  if (!stepId) return "All done";
  if (stepId === "welcome" || stepId === BRIEFING_STEP || stepId === "goggles" || stepId === "tour") return "Getting started";
  // fill-1, drain-1, sample-1 are the rough trial's setup.
  if (stepId === "wrap-up") return "Wrapping up";
  const trial = Number(stepId.split("-")[1]);
  return trial === ROUGH ? "Rough trial" : `Trial ${trial - 1}`;
}

// Replies to steps tried before it's time: each says why, and what comes first.

/** Pipetting the acid before the burette is set up (guided rough trial: the acid goes in last). */
export const ACID_TOO_EARLY: Line[] = [
  {
    text: (s) =>
      !s.buretteFilled
        ? "Not yet! The acid goes in last. First fill the burette: click the NaOH bottle."
        : s.readingML < 0
          ? "Not yet! First run a little NaOH out into the waste beaker so the meniscus is on the scale. If the acid were in, that would land in it."
          : "Not yet! Record the burette's starting reading on the computer first, then the acid goes in.",
    mood: "thinking",
    gesture: "point",
    at: "burette",
  },
];

/**
 * The steps where the stopcock may open (guided): bringing the meniscus onto
 * the scale, and titrating. Anywhere else it stays shut, and Salty says why.
 */
export const STOPCOCK_STEPS: readonly string[] = [`drain-${ROUGH}`, ...[ROUGH, ...ACCURATE].map((t) => `titrate-${t}`)];
/** Steps after a trial's endpoint, before the next one starts: more NaOH would spoil the final reading. */
const AFTER_ENDPOINT = [ROUGH, ...ACCURATE].flatMap((t) => [`lookfinal-${t}`, `final-${t}`, `calculate-${t}`]);
/** How far below the 0.00 line the drain step may run, mL, before Salty calls it. */
export const DRAIN_LIMIT_ML = 2;

/** The stopcock tried outside its steps: said in turn, so a repeat gets new words. */
export const STOPCOCK_NOT_YET: Line[][] = [
  [{ text: "Not yet: we'll open the stopcock when it's time to titrate.", mood: "thinking", gesture: "point", at: "stopcock" }],
  [{ text: "Hold off on the stopcock for now. Every drop that runs out before we titrate is NaOH we can't count.", mood: "worried", gesture: "point", at: "stopcock" }],
  [{ text: "Still not time for the stopcock. Let's finish setting up first: the task box says what's next.", mood: "worried", gesture: "scratch", at: "stopcock" }],
];
/** The stopcock tried after the endpoint, before the final reading's recorded. */
export const STOPCOCK_TRIAL_DONE: Line[] = [
  { text: "Not now: this trial's at its endpoint. Any more NaOH would spoil the final reading.", mood: "thinking", gesture: "point", at: "stopcock" },
];
/** Which reply the stopcock gets at this step (null: it may open). */
export function stopcockReply(stepId: string | undefined, tries: number): Line[] | null {
  if (!stepId || stepId === "wrap-up" || STOPCOCK_STEPS.includes(stepId)) return null;
  if (AFTER_ENDPOINT.includes(stepId)) return STOPCOCK_TRIAL_DONE;
  return STOPCOCK_NOT_YET[tries % STOPCOCK_NOT_YET.length];
}
/** Running more than DRAIN_LIMIT_ML out into the waste beaker (the lab closes the stopcock). */
export const DRAINED_TOO_FAR: Line[] = [
  {
    text: "Whoa, that's plenty! The meniscus only needs to be on the scale, just past 0.00. NaOH in the waste beaker is NaOH we can't use.",
    mood: "worried",
    gesture: "point",
    at: "stopcock",
  },
];

/** Opening the stopcock with nothing in the burette. */
export const BURETTE_EMPTY: Line[] = [
  { text: "There's nothing in the burette yet. Click the NaOH bottle to fill it first.", mood: "thinking", gesture: "point", at: "naoh" },
];

/** Swirling before the flask has its sample. */
export const NOTHING_TO_SWIRL: Line[] = [
  { text: "The flask's still empty, so there's nothing to swirl yet. The acid goes in first, after the burette is ready.", mood: "thinking", at: "flask" },
];

/** New trial before the guided rough trial's sample is in. */
export const NEW_TRIAL_NOT_YET: Line[] = [
  {
    text: "Not for this first one: we're setting it up by hand, so you see every step. After this trial, New trial will set up a fresh one for you.",
    mood: "confident",
    at: "student",
  },
];

/** Where Salty picks up when a trial is started over (New trial mid-trial): its initial reading. */
export const restartStep = (trial: number) => LOOK_STEP.initialReadingML(trial);

/** Said as a trial starts over, before that trial's first reading. */
export const restarted = (trial: number): Line[] => [
  {
    text: `Fresh start for ${label(trial)}: a new 25.00 mL sample and a refilled burette. Its readings are cleared, so we'll record them again.`,
    mood: "happy",
    gesture: "thumbs",
    at: "flask",
  },
];

/** A final reading that isn't past the initial one (or an initial reading past the final one). */
export const READING_OUT_OF_ORDER: Line[] = [
  {
    text: "That can't be right: the final reading is always bigger than the initial one, because the level goes down the burette as the NaOH runs out. Take another look at the burette.",
    mood: "thinking",
    gesture: "point",
    at: "burette",
  },
];

/** Calculate with readings that would give a titre of zero or less. */
export const TITRE_NOT_POSITIVE: Line[] = [
  { text: "Those readings would give a titre of zero or less. The final reading has to be bigger than the initial one: check both.", mood: "thinking", gesture: "point", at: "computer" },
];

/** Calculate before both of the trial's readings are recorded. */
export const CALCULATE_NOT_YET: Line[] = [
  { text: "Record both readings first. The titre is the final reading minus the initial one.", mood: "thinking", gesture: "point", at: "computer" },
];

/** Clicking something while the hand is still doing the last thing. */
export const HAND_BUSY: Line[] = [{ text: "One thing at a time! Let your hand finish what it's doing.", mood: "focused", at: "student" }];

/** Said when a saved attempt comes back (docs/lab-attempts-design.md §4.3); then the step starts again from its first line. */
export const WELCOME_BACK: Line[] = [{ text: "Welcome back! Here's where we were.", mood: "happy", gesture: "wave", at: "student" }];

/** Every reply to a click: a new one replaces any not yet finished. */
export const REPLIES: readonly Line[] = [
  ...WRONG_INDICATOR,
  ...READING_REPLIES,
  ...ALREADY_FILLED,
  ...FILL_STOPCOCK_OPEN,
  ...SAMPLE_ALREADY_IN,
  ...NO_SAMPLE_YET,
  ...INDICATOR_ALREADY_IN,
  ...ACID_TOO_EARLY,
  ...BURETTE_EMPTY,
  ...STOPCOCK_NOT_YET.flat(),
  ...STOPCOCK_TRIAL_DONE,
  ...DRAINED_TOO_FAR,
  ...NOTHING_TO_SWIRL,
  ...NEW_TRIAL_NOT_YET,
  ...CALCULATE_NOT_YET,
  ...READING_OUT_OF_ORDER,
  ...TITRE_NOT_POSITIVE,
  ...HAND_BUSY,
];
