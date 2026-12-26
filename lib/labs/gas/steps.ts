import type { Briefing } from "../core/guide";
import { seededRandom } from "../core/sim/random";
import { excited, focused, happy, show, type Field, type Say, type Step } from "../guided/engine";
import { HOT_WATER, ICE_WATER, R, ROOM, bottle, can, digits, free, locked, pressureOf, type Need, type Stage, type ToolId } from "./gas";

// The guided run, as data: Unit 8's notes on kinetic theory and gas laws, with
// the class's own demonstrations (docs/labs/gas-laws-lab.md). Every step shows
// or teaches before it asks, and a wrong answer is met with what the mistake
// was.

export type Letter = "P" | "V" | "T" | "n";
/** The picture on the card beside the light. */
export type Card =
  /** What's been done so far, with P, V and T after each. `last`: only this many. */
  | { show: "trials"; last: number }
  /** What goes up and down together. */
  | { show: "pair"; held: Letter; pairs: "TP" | "TV" | "VP" }
  /** PV = nRT with each number's arrow to its place. `find`: the letter that's asked. `answer`: written in. */
  | { show: "law"; find: Letter; given: Partial<Record<Letter, string>>; answer?: string }
  /** Inside against outside, for the can. */
  | { show: "can" }
  | null;

export type PartId = "motion" | "heat" | "expand" | "squeeze" | "can" | "law" | "mystery";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "motion", name: "What a gas is doing" },
  { id: "heat", name: "Temperature and pressure" },
  { id: "expand", name: "Temperature and volume" },
  { id: "squeeze", name: "Pressure and volume" },
  { id: "can", name: "The crushed can" },
  { id: "law", name: "The ideal gas law" },
  { id: "mystery", name: "Mystery questions" },
];
export type LabStep = Step<Stage, Need, Card, PartId>;

export const TITLE = "Gas laws";
export const BRIEFING: Briefing = {
  goal: { text: "Heat, cool and squeeze a gas while you watch its particles, and find out what makes pressure, volume and temperature change." },
  why: [{ text: "Balloons shrink in the cold, and a metal can crush itself. Both happen for the same reason. By the end you'll be able to explain them, and find a gas's pressure, volume or moles with one equation." }],
  ideas: [
    { term: "Pressure (P)", text: "how hard the particles push on the walls when they hit them. Measured in atmospheres, atm." },
    { term: "Volume (V)", text: "how much space the gas takes up. Measured in liters, L." },
    { term: "Temperature (T)", text: "the average kinetic energy of the particles. Measured in kelvins, K." },
    { term: "Kinetic energy", text: "the energy of motion." },
  ],
  plan: [{ text: "Change one thing at a time in a cylinder of gas, put a balloon in ice water, crush a can, use PV = nRT, then answer seven mystery questions. You'll want a calculator for the last two parts." }],
};
export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! We're going to push a gas around and see what it does.", mood: "happy", gesture: "wave" },
  { text: "This is a hologram table. In the light is a cylinder of gas, with its particles drawn huge. The displays over it say the gas's pressure, volume and temperature.", mood: "confident", gesture: "point", at: "viewer" },
];

const rotate = <T,>(xs: T[], by: number) => [...xs.slice(by % xs.length), ...xs.slice(0, by % xs.length)];
const does = (tool: ToolId, from: Stage, to: Stage): Pick<LabStep, "load" | "need"> => ({ load: from, need: { tool, to } });
const pick3 = (id: string, label: string, right: string, others: string[], turn: number, help: (given: string) => string, how?: string): Field => ({ id, label, kind: "choice", choices: rotate([right, ...others], turn), right, help, how });

/** A number worked out with PV = nRT, and what the usual mistakes were. */
function lawField(find: Letter, v: { P?: number; V?: number; n?: number; T?: number }, label: string): Field {
  const [P, V, n, T] = [v.P ?? 0, v.V ?? 0, v.n ?? 0, v.T ?? 0];
  const answer = { P: (n * R * T) / V, V: (n * R * T) / P, n: (P * V) / (R * T), T: (P * V) / (n * R) }[find];
  const right = find === "T" ? String(Math.round(answer)) : answer < 1 ? String(Number(answer.toPrecision(2))) : answer < 10 ? answer.toFixed(1) : digits(answer);
  const working = {
    P: `Divide both sides by V: P = nRT ÷ V. That's ${n} × 0.0821 × ${T} ÷ ${V} = ${right} atm.`,
    V: `Divide both sides by P: V = nRT ÷ P. That's ${n} × 0.0821 × ${T} ÷ ${P} = ${right} L.`,
    n: `Divide both sides by RT: n = PV ÷ RT. That's ${P} × ${V} ÷ (0.0821 × ${T}) = ${right} mol.`,
    T: `Divide both sides by nR: T = PV ÷ nR. That's ${P} × ${V} ÷ (${n} × 0.0821) = ${right} K.`,
  }[find];
  const slips: [number, string][] = [
    [find === "n" ? P * V * R * T : find === "P" ? n * R * T * V : find === "V" ? n * R * T * P : P * V * n * R, "You multiplied by something that belongs on the bottom. "],
    [find === "n" ? ((P * V) / R) * T : find === "T" ? ((P * V) / n) * R : 1 / answer, "It's upside down, or your calculator needs parentheses around the bottom. "],
    [find === "n" ? 1 / answer : answer / R, find === "n" ? "It's upside down. " : "Did you leave out R? "],
    [answer * R, "Did you leave out R? "],
    [find === "n" ? (P * V) / (R * (T - 273)) : (answer * (T - 273)) / T, "Use kelvins, not degrees Celsius. "],
  ];
  return {
    id: find,
    label,
    kind: "number",
    near: 0.03,
    right,
    help: (g) => {
      const x = Number(g);
      return `${g && x > 0 ? (slips.find(([s]) => Number.isFinite(s) && s > 0 && Math.abs(x - s) <= 0.03 * s)?.[1] ?? "") : ""}${working}`;
    },
    how: working,
  };
}

// ---------------------------------------------------------------- the mystery questions

/** None is in the notes, the mini-lab or the class's virtual lab. */
const SHARES = [
  { k: 3, from: 6, to: 2 },
  { k: 4, from: 8, to: 2 },
  { k: 5, from: 10, to: 2 },
] as const;
const VOLUMES = [
  { n: 3, P: 2, T: 310 },
  { n: 0.4, P: 1.6, T: 320 },
  { n: 5, P: 4, T: 290 },
] as const;
const CO2 = [0.62, 0.85, 1.1] as const;
const HELD = [
  { rows: [["1.2 atm", "10 L", "300 K"], ["2.4 atm", "10 L", "600 K"]], held: "Volume", why: "It's 10 L in both rows. The pressure and the temperature both doubled, so the container couldn't change size." },
  { rows: [["1.0 atm", "5 L", "200 K"], ["1.0 atm", "10 L", "400 K"]], held: "Pressure", why: "It's 1.0 atm in both rows. The volume and the temperature both doubled, so the container could stretch." },
  { rows: [["1.5 atm", "8 L", "290 K"], ["3.0 atm", "4 L", "290 K"]], held: "Temperature", why: "It's 290 K in both rows. The volume was cut in half and the pressure doubled." },
] as const;

function mysterySteps(seed: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const turn = () => Math.floor(random() * 3);
  const line = focused("This one counts. Take your time, then press Check.");
  const hotter = pick([true, false]);
  const share = pick(SHARES);
  const volume = pick(VOLUMES);
  const co2 = pick(CO2);
  const held = pick(HELD);
  return [
    {
      id: "mystery-tank",
      part: "mystery",
      tests: "heat",
      say: [happy("You've got all the pieces. Last part: seven mystery questions. These count toward your score. Each gets one check, and then I'll explain it, right or wrong."), happy("They only use what you've already done. You can open your notebook any time, and you'll need your calculator for two of them.")],
      load: locked(1, 300),
      task: "Mystery 1 of 7: a steel tank",
      line,
      ask: hotter ? "A sealed steel tank of gas sits in the sun and gets hotter. Steel can't stretch." : "A sealed steel tank of gas is carried into a freezer. Steel can't shrink.",
      fields: [
        pick3("pressure", "What happens to the pressure?", hotter ? "It goes up." : "It goes down.", [hotter ? "It goes down." : "It goes up.", "It stays the same."], turn(), () => `The volume can't change, so pressure follows temperature: ${hotter ? "hotter means more pressure" : "colder means less pressure"}.`),
        pick3("why", "Why?", hotter ? "The particles move faster, so they hit the walls harder and more often." : "The particles move slower, so they hit the walls more gently and less often.", [hotter ? "Heat makes more particles." : "The cold uses up some particles.", hotter ? "The particles get bigger." : "The particles get smaller."], turn(), (g) => `${/get (bigger|smaller)/.test(g) ? "Particles don't change size. " : "The tank is sealed, so the number of particles stays the same. "}Only their speed changes.`),
      ],
      final: true,
      prove: locked(1, hotter ? 600 : 150),
    },
    {
      id: "mystery-ball",
      part: "mystery",
      tests: "expand",
      say: [],
      load: free(1, 300),
      task: "Mystery 2 of 7: a balloon in the snow",
      line,
      ask: "A party balloon is full in a warm room. You carry it outside on a snowy day, and it gets smaller. It isn't leaking.",
      fields: [
        pick3("why", "Why does it get smaller?", "The particles slow down and push less, so the air outside squeezes the balloon in.", ["Some of the particles disappear in the cold.", "The particles speed up and pull the balloon in."], turn(), (g) => `${/disappear/.test(g) ? "It isn't leaking, so every particle is still in there. " : "Colder particles move slower, not faster, and they don't pull. "}The particles hit the balloon more gently, so the outside air pushes it in until the pressures match again.`),
      ],
      final: true,
      prove: free(1, 150),
    },
    {
      id: "mystery-pump",
      part: "mystery",
      tests: "squeeze",
      say: [],
      load: locked(1, 300, ROOM),
      task: "Mystery 3 of 7: a bicycle pump",
      line,
      ask: `Gas in a pump is at 1.0 atm. You push it from ${share.from} L down to ${share.to} L. The temperature stays the same, and nothing gets out.`,
      fields: [
        {
          id: "pressure",
          label: "New pressure, in atm",
          kind: "number",
          near: 0.02,
          right: String(share.k),
          help: (g) => `${g && Math.abs(Number(g) - 1 / share.k) < 0.02 ? "That's lower, but squeezing raises the pressure. " : g && Number(g) === share.from - share.to ? "Divide the volumes. Don't subtract them. " : ""}${share.from} ÷ ${share.to} = ${share.k}, so the volume is ${share.k} times smaller. That makes the pressure ${share.k} times bigger: ${share.k} atm.`,
        },
      ],
      final: true,
      prove: locked(1, 300, ROOM / 4),
    },
    {
      id: "mystery-table",
      part: "mystery",
      tests: "squeeze",
      say: [],
      load: free(1, 300),
      task: "Mystery 4 of 7: read a table",
      line,
      ask: `Someone tested a gas twice. First: ${held.rows[0].join(", ")}. Then: ${held.rows[1].join(", ")}.`,
      fields: [
        { id: "held", label: "Which one did they hold the same?", kind: "choice", choices: ["Pressure", "Volume", "Temperature"], right: held.held, help: () => held.why },
      ],
      final: true,
    },
    {
      id: "mystery-can",
      part: "mystery",
      tests: "can",
      say: [],
      load: can(),
      task: "Mystery 5 of 7: a jar lid",
      line,
      ask: "Someone closes a jar while it's full of hot steam. When it cools, the lid is pulled tight and curves down.",
      fields: [
        pick3("why", "What pushes the lid down?", "The air outside. There's less pressure inside now.", ["The cold. It pulls the lid down.", "The steam. It pushes harder when it cools."], turn(), (g) => `${/cold/i.test(g) ? "Cold can't pull. " : "Cooler steam pushes less, not more. "}Most of the steam turned back into water, so few gas particles are left to push out. The air outside still pushes at 1 atm, so it wins.`),
      ],
      final: true,
      prove: can(true),
    },
    {
      id: "mystery-volume",
      part: "mystery",
      tests: "law",
      say: [],
      load: free(1, 300),
      task: "Mystery 6 of 7: find the volume",
      line: focused("Get V by itself first. Then use your calculator."),
      ask: `${volume.n} mol of helium is at ${volume.P} atm and ${volume.T} K.`,
      card: { show: "law", find: "V", given: { n: `${volume.n} mol`, P: `${volume.P} atm`, T: `${volume.T} K` } },
      fields: [lawField("V", volume, "Volume, in liters")],
      final: true,
    },
    {
      id: "mystery-moles",
      part: "mystery",
      tests: "law",
      say: [],
      load: free(1, 300),
      task: "Mystery 7 of 7: count the gas",
      line: focused("Last one! Get n by itself first."),
      ask: `Vinegar and baking soda make ${co2} L of carbon dioxide at 1.0 atm and 298 K.`,
      card: { show: "law", find: "n", given: { V: `${co2} L`, P: "1.0 atm", T: "298 K" } },
      fields: [lawField("n", { P: 1, V: co2, T: 298 }, "Moles of CO₂")],
      final: true,
    },
  ];
}

// ---------------------------------------------------------------- the run

/** Every step after Salty's opening. `seed` chooses the mystery questions. */
export function makeSteps(seed: number): LabStep[] {
  return [
    // ------------------------------------------------ what a gas is doing
    {
      id: "warm",
      part: "motion",
      say: [
        show("Each ball is a gas particle. They're far apart, and they never stop moving. The streak behind each one shows how fast it's going."),
        show("They fly straight until they hit something. Watch the walls: every yellow flash is a hit. All those little hits together are the gas's pressure."),
      ],
      ...does("heat", free(), free(1, 600)),
      task: "Heat the gas",
      line: show("Now turn on the heat, and watch the streaks.", "heat"),
      then: [
        show("Longer streaks: the particles are moving faster. Moving things have kinetic energy, the energy of motion, so the particles have more of it now."),
        happy("That's all temperature is: the average kinetic energy of the particles. Hotter means faster, and colder means slower."),
      ],
    },
    {
      id: "chill",
      part: "motion",
      say: [happy("This idea is called the kinetic molecular theory: everything is made of tiny particles that are always moving. In a solid they shake in place, in a liquid they slide past each other, and in a gas they fly around freely.")],
      ...does("cool", free(), free(1, 150)),
      task: "Cool the gas",
      line: show("Now cool it down. What happens to the streaks?", "cool"),
      then: [show("Slower, but they didn't stop. The displays use kelvins, K. It's a scale that starts at zero motion, so 150 K has half the kinetic energy of 300 K. Room temperature is about 300 K.")],
    },
    {
      id: "motion-card",
      part: "motion",
      say: [],
      task: "Record what you saw",
      line: focused("Two quick questions about those particles."),
      ask: "Heating and cooling a gas",
      fields: [
        pick3("temperature", "What does temperature measure?", "The particles' average kinetic energy", ["The number of particles", "The size of the particles"], 1, () => "The particles didn't change in number or in size. Their speed changed. Faster particles have more kinetic energy, and temperature measures the average."),
        pick3("pressure", "What causes a gas's pressure?", "Particles hitting the walls", ["Particles hitting each other", "The gas's weight"], 2, (g) => `${g.includes("each other") ? "They do hit each other, but that doesn't push on the walls. " : g.includes("weight") ? "The gas weighs very little. " : ""}Every yellow flash was a particle hitting a wall. All of those pushes together are the pressure.`),
      ],
    },
    // ------------------------------------------------ temperature and pressure
    {
      id: "heat-locked",
      part: "heat",
      say: [
        show("There are three things to keep track of, so we'll hold one still and change another. First, volume. The piston, the lid on top, is locked with a red pin, so the gas can't take up more space."),
        show("Look at the displays before you start: 1.00 atm and 300 K."),
      ],
      ...does("heat", locked(), locked(1, 600)),
      task: "Heat the gas with the piston locked",
      line: show("Turn on the heat. Which displays change?", "heat"),
      then: [
        show("The temperature doubled, and so did the pressure. The volume didn't change, because the piston is locked."),
        show("Look at the flashes. Faster particles hit the walls harder, and they hit more often. Harder hits and more hits mean more pressure."),
      ],
    },
    {
      id: "heat-card",
      part: "heat",
      say: [show("Here it is in a picture. When the volume stays the same, temperature and pressure go up together, and they come down together. This is called Gay-Lussac's law.", "student")],
      card: { show: "pair", held: "V", pairs: "TP" },
      task: "Predict what cooling does",
      line: focused("The piston is still locked. Now think about cooling instead."),
      ask: "The piston is locked at 300 K and 1.00 atm. You cool the gas to 150 K.",
      load: locked(),
      fields: [
        pick3("pressure", "What happens to the pressure?", "It drops to 0.50 atm", ["It rises to 2.00 atm", "It stays at 1.00 atm"], 1, (g) => `${g.includes("rises") ? "That's what heating did. " : g.includes("stays") ? "The volume stays the same, but the pressure doesn't. " : ""}150 K is half of 300 K. The particles have half the kinetic energy, so they push half as hard: half of 1.00 atm is 0.50 atm.`),
        pick3("why", "Why?", "Slower particles hit the walls less often and more gently", ["Fewer particles are in there", "The gas takes up less space"], 2, (g) => `${g.includes("Fewer") ? "Nothing got out, so there are just as many. " : g.includes("space") ? "The piston is locked, so the space can't change. " : ""}The only thing that changed is how fast they move. Slower particles hit less often, and more gently.`),
      ],
      prove: locked(1, 150),
      then: [excited("0.50 atm, just as you said! That's why car tires look flat on a cold morning.")],
    },
    // ------------------------------------------------ temperature and volume
    {
      id: "heat-free",
      part: "expand",
      say: [
        show("Now the pin is out, so the piston can slide. Air outside pushes in on it at 1 atm, and the gas pushes out. It stops moving when the two pushes match."),
      ],
      ...does("heat", free(), free(1, 600)),
      task: "Heat the gas with the piston free",
      line: show("Same heat as before. But this time, watch the piston.", "heat"),
      then: [
        show("The hits got harder, so the gas pushed the piston out. More room means each particle takes longer to reach a wall, so there are fewer hits. It stopped when the pressure was back to 1.00 atm."),
        show("So the temperature doubled, and this time the volume doubled. When the pressure stays the same, temperature and volume go up together. This is Charles's law."),
      ],
    },
    {
      id: "balloon-ice",
      part: "expand",
      say: [show("You've seen this one in class: a balloon stretched over a bottle. A balloon can stretch, so it works like the free piston. The number of particles inside never changes.")],
      ...does("cool", bottle(HOT_WATER), bottle(ICE_WATER)),
      task: "Put the bottle in ice water",
      line: show("The bottle is in hot water now, and the balloon stands up. Move it to the ice water.", "cool"),
      then: [show("The balloon went limp. Slower particles push less, so the air outside pushed the balloon in. The particles are all still there. They just take up less space.")],
    },
    {
      id: "expand-card",
      part: "expand",
      say: [],
      card: { show: "pair", held: "P", pairs: "TV" },
      load: free(),
      task: "Predict what cooling does",
      line: focused("The piston is free again, like the balloon."),
      ask: "The piston is free, and the gas is at 300 K and 24.6 L. You cool it to 150 K.",
      fields: [
        pick3("volume", "What happens to the volume?", "It shrinks to 12.3 L", ["It grows to 49.3 L", "It stays at 24.6 L"], 2, (g) => `${g.includes("grows") ? "That's what heating did. " : g.includes("stays") ? "It would stay the same if the piston were locked, but it's free. " : ""}150 K is half of 300 K, so the volume is cut in half too: half of 24.6 L is 12.3 L.`),
        pick3("held", "Which one stays the same?", "Pressure", ["Volume", "Temperature"], 1, () => "The piston is free, so it moves until the gas pushes just as hard as the air outside. That's always 1 atm, so pressure stays the same."),
      ],
      prove: free(1, 150),
    },
    // ------------------------------------------------ pressure and volume
    {
      id: "squeeze",
      part: "squeeze",
      say: [show("One pair is left: pressure and volume. This time the temperature stays at 300 K, so the particles keep the same speed the whole time.")],
      ...does("squeeze", locked(), locked(1, 300, ROOM / 2)),
      task: "Squeeze the gas to half its volume",
      line: show("Push the piston in. Keep an eye on the flashes.", "squeeze"),
      then: [
        show("Half the space, and twice the pressure! The particles aren't faster. But the walls are closer, so they hit them twice as often."),
        happy("It's what you feel when you squeeze a sealed bottle: the smaller you make it, the harder it pushes back."),
      ],
    },
    {
      id: "squeeze-more",
      part: "squeeze",
      say: [],
      ...does("squeeze", locked(1, 300, ROOM / 2), locked(1, 300, ROOM / 4)),
      task: "Squeeze it in half again",
      line: show("Do it one more time. Can you guess the pressure before you see it?", "squeeze"),
      then: [
        show("A quarter of the space, and 4 times the pressure: 4.00 atm."),
        show("So these two go in opposite directions. When one goes up, the other comes down by the same number of times. We say they're inversely proportional. This is Boyle's law."),
        show("Temperature with pressure, and temperature with volume, go in the same direction. We say those are directly proportional."),
      ],
    },
    {
      id: "squeeze-card",
      part: "squeeze",
      say: [],
      card: { show: "pair", held: "T", pairs: "VP" },
      load: locked(1, 300, ROOM / 2),
      task: "Now let it back out",
      line: focused("The gas is at 2.00 atm. This time the piston goes out, not in."),
      ask: "The gas is at 12.3 L and 2.00 atm. You pull the piston out to 24.6 L. The temperature stays the same.",
      fields: [
        pick3("pressure", "What happens to the pressure?", "It drops to 1.00 atm", ["It rises to 4.00 atm", "It stays at 2.00 atm"], 0, (g) => `${g.includes("rises") ? "That's what squeezing does. " : ""}The volume doubled, so the pressure is cut in half. Half of 2.00 atm is 1.00 atm.`),
        pick3("why", "Why?", "The walls are farther away, so particles hit them less often", ["The particles slow down", "Some particles got out"], 1, (g) => `${g.includes("slow") ? "The temperature didn't change, so neither did their speed. " : g.includes("got out") ? "Nothing got out. " : ""}The particles have farther to go between hits, so there are fewer hits each second.`),
      ],
      prove: locked(),
    },
    {
      id: "pairs-again",
      part: "squeeze",
      again: ["heat-card", "expand-card", "squeeze-card"],
      say: [happy("Here's one more, for extra practice.")],
      card: null,
      load: locked(1, 600),
      task: "Match each change",
      line: focused("For each one, think about what the particles do."),
      ask: "What happens in each one?",
      fields: [
        pick3("a", "Volume stays the same, temperature goes down", "Pressure goes down", ["Pressure goes up", "Pressure stays the same"], 1, () => "Slower particles hit the walls less often and more gently, so the pressure goes down."),
        pick3("b", "Temperature stays the same, volume goes down", "Pressure goes up", ["Pressure goes down", "Pressure stays the same"], 2, () => "The walls are closer, so the particles hit them more often. The pressure goes up."),
        pick3("c", "Pressure stays the same, temperature goes up", "Volume goes up", ["Volume goes down", "Volume stays the same"], 1, () => "Faster particles push the piston out until the pressures match again. The volume goes up."),
      ],
    },
    // ------------------------------------------------ the can
    {
      id: "can-ice",
      part: "can",
      say: [
        show("Here's the other one from class. This can had a little water in it. The water boiled, and now the can is full of water vapor. That's water as a gas, at 373 K."),
        show("Air pushes in on the can from every side, all the time. The can keeps its shape because the hot gas inside pushes out just as hard."),
      ],
      ...does("cool", can(), can(true)),
      task: "Flip the hot can into ice water",
      line: show("Turn the can upside down into the ice water, so no air can get in.", "cool"),
      then: [
        show("Crushed! Two things happened. The particles slowed down. And most of the water vapor turned back into liquid water: those blue drops. So there are very few gas particles left to push out."),
        show("The inside pressure dropped far below 1 atm. But the air outside still pushes at 1 atm, so it crushed the can. Nothing pulled from the inside."),
      ],
    },
    {
      id: "can-card",
      part: "can",
      say: [],
      card: { show: "can" },
      task: "Explain the can",
      line: focused("Think about who's pushing, and how hard."),
      ask: "The crushed can",
      fields: [
        pick3("who", "What crushed the can?", "The air outside", ["The cold water pulling on it", "The gas inside pulling on it"], 1, (g) => `${g.includes("pulling") ? "A gas can't pull, and neither can cold. They can only push. " : ""}The air outside pushes in at 1 atm. When the push from inside almost disappeared, the outside air won.`),
        pick3("vapor", "Why did the pressure inside drop so much?", "Most of the vapor became liquid, so few gas particles are left", ["The particles got smaller", "Cold air got into the can"], 2, (g) => `${g.includes("smaller") ? "Particles don't change size. " : g.includes("air got") ? "The opening is under water, so no air can get in. " : ""}Water vapor turns to liquid when it cools. Fewer gas particles make fewer hits, and the ones left are slower.`),
      ],
      then: [happy("This is a good place for a break if you need one. Your place is saved, here and at every step.")],
    },
    // ------------------------------------------------ PV = nRT
    {
      id: "add-gas",
      part: "law",
      say: [show("There's one more thing you can change: how much gas there is. We count it in moles, n. The cylinder has 1 mole now. The piston is free, and we'll keep the temperature the same.")],
      ...does("gas", free(), free(2)),
      task: "Add one more mole of gas",
      line: show("Open the gas tank to let in 1 more mole.", "gas"),
      then: [show("Twice as many particles take up twice the space. So volume goes up with moles, too.")],
    },
    {
      id: "law-pressure",
      part: "law",
      say: [
        show("One equation holds everything you've found: PV = nRT. It's the ideal gas law. R is a constant: a number that never changes. It's 0.0821 when you use atm, liters, moles and kelvins.", "student"),
        show("Follow the arrows on the card. We want V, so divide both sides by P: V = nRT ÷ P. Put in each number. 1 × 0.0821 × 300 ÷ 1.00 is 24.6 L. That's what the display said!", "student"),
        happy("Now you try. This time you want P, so you divide both sides by V instead."),
      ],
      load: locked(1, 600, ROOM / 2),
      off: ["P"],
      card: { show: "law", find: "V", given: { P: "1.00 atm", n: "1 mol", T: "300 K" }, answer: "24.6 L" },
      task: "Find the pressure",
      line: focused("The pressure display is off, because that's the question. Use your calculator."),
      ask: "1 mole of gas is locked in at 12.3 L and 600 K.",
      fields: [
        pick3("rule", "Which one gives you P?", "P = nRT ÷ V", ["P = nRT × V", "P = V ÷ nRT"], 1, () => "Start with PV = nRT. P is multiplied by V, so divide both sides by V to get P alone: P = nRT ÷ V."),
        lawField("P", { n: 1, V: 12.3, T: 600 }, "Pressure, in atm"),
      ],
      then: [excited("4.0 atm, and the display agrees!")],
    },
    {
      id: "law-celsius",
      part: "law",
      say: [
        show("A common mistake: using degrees Celsius. PV = nRT only works in kelvins. To change Celsius to kelvins, add 273. So 27 °C is 27 + 273 = 300 K.", "student"),
      ],
      load: free(),
      task: "Change Celsius to kelvins",
      line: focused("Add 273."),
      ask: "A classroom is at 25 °C.",
      fields: [{ id: "kelvin", label: "Temperature, in K", kind: "number", near: 0.001, right: "298", help: (g) => `${Number(g) === 248 || Number(g) === -248 ? "You subtracted. " : g === "25" ? "That's still Celsius. " : ""}25 + 273 = 298 K.` }],
      then: [happy("298 K. You'll see that number a lot, because it's room temperature in a lab.")],
    },
    {
      id: "law-moles",
      part: "law",
      say: [
        show("In class, you collected carbon dioxide and used its volume to find the moles. Here's how that works. To get n, divide both sides by R and T: n = PV ÷ RT.", "student"),
        show("On the card, 0.73 L of CO₂ is at 1.0 atm and 298 K. Multiply the top: 1.0 × 0.73. Multiply the bottom: 0.0821 × 298. Then divide, and you get 0.030 mol.", "student"),
      ],
      load: locked(2, 300, ROOM),
      off: ["n"],
      card: { show: "law", find: "n", given: { P: "1.0 atm", V: "0.73 L", T: "298 K" }, answer: "0.030 mol" },
      task: "Find the moles",
      line: focused("On your calculator, work out the bottom first, or put parentheses around it."),
      ask: "A tank holds 24.6 L of gas at 2.0 atm and 300 K.",
      fields: [lawField("n", { P: 2, V: 24.6, T: 300 }, "Moles of gas")],
      then: [excited("2.0 moles. You just counted gas particles without seeing a single one!")],
    },
    {
      id: "law-again",
      part: "law",
      again: ["law-pressure", "law-celsius", "law-moles"],
      say: [happy("Here's one more, for extra practice.")],
      load: free(),
      card: { show: "law", find: "V", given: { P: "2.0 atm", n: "0.60 mol", T: "400 K" } },
      task: "Find the volume",
      line: focused("Get V by itself. What do you divide by?"),
      ask: "0.60 mol of gas is at 2.0 atm and 400 K.",
      fields: [
        pick3("rule", "Which one gives you V?", "V = nRT ÷ P", ["V = nRT × P", "V = P ÷ nRT"], 2, () => "Start with PV = nRT. V is multiplied by P, so divide both sides by P: V = nRT ÷ P."),
        lawField("V", { n: 0.6, P: 2, T: 400 }, "Volume, in liters"),
      ],
    },
    ...mysterySteps(seed),
  ];
}

/** Free play: what the gas is doing, in words. */
export function gasFacts(s: Stage): string[] {
  if (s.scene === "bottle") return [s.T === HOT_WATER ? "Fast particles push the balloon out." : s.T === ICE_WATER ? "Slow particles push less, so the air outside pushes the balloon in." : "At room temperature, the balloon is partly full.", "The number of particles never changes."];
  if (s.scene === "can") return [s.crushed ? "Most of the vapor became liquid, so the air outside won." : "The hot vapor inside pushes out as hard as the air pushes in."];
  return [`PV = nRT: ${digits(pressureOf(s))} × ${digits(s.V)} = ${s.n} × 0.0821 × ${s.T}`, s.piston === "free" ? "The piston is free, so the pressure stays at 1 atm." : "The piston is locked, so the volume stays the same."];
}
