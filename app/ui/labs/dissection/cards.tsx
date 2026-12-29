import { useMemo, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { near } from "@/lib/labs/dissection/names";
import { boneOf, bonesIn, partsOf } from "@/lib/labs/dissection/bones";
import { actionsOf, boneThing, doesTheSame, gaveInWords, isTyped, jobsFor, lower as low, stationsIn, MAX_ANSWER, nearBone, type Skill, type Station } from "@/lib/labs/dissection/practical";
import type { Check, Muscle, Region } from "@/lib/labs/dissection/region";
import type { Sex } from "@/lib/labs/dissection/regions";
import { TRIES } from "@/lib/labs/dissection/scoring";
import { HandInButton } from "../shell/hand-in";
import type { Look } from "./table";

// The dissection table's card: peel the layers, look at one muscle, practice
// names, actions, origins and insertions, and take the lab practical.

const small = "min-h-11 rounded-lg border-[1.5px] px-3 py-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
export const quiet = `${small} border-[#4f93b3] bg-[#0b1a28] text-[#dcf0f8] hover:bg-[#153047]`;
export const lit = `${small} border-[#4fd2ff] bg-[#0b6ea6] text-white`;
export const link = `${small} border-transparent text-[#8fe4ff]`;
const inputLook = "min-h-11 w-full rounded-lg border-[1.5px] border-[#4f93b3] bg-[#071420] px-3 text-base text-[#eefaff] placeholder:text-[#8fb4c6] focus-visible:outline-2 focus-visible:outline-[#4fd2ff]";
export type Mood = "happy" | "worried" | "excited" | "thinking";
type Say = (t: string, m?: Mood) => void;

/** What to show over the model: the same switches wherever the student is. */
export function Show({ labels, onLabels, colors, onColors, through, onThrough, dim, onDim, bones }: { /** A set of bones: the colors are its key parts, once one is in the hand. */ bones?: "all" | "one"; labels: boolean; onLabels: () => void; colors: boolean; onColors: () => void; through?: boolean; onThrough?: () => void; dim?: boolean; onDim?: () => void }) {
  return (
    <div className="mb-3 border-b border-[#24516c] pb-3 max-sm:order-last max-sm:mt-4 max-sm:mb-0 max-sm:border-t max-sm:border-b-0 max-sm:pt-3 max-sm:pb-0">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        <button type="button" aria-pressed={labels} className={labels ? lit : quiet} title="Press L" onClick={onLabels}>Labels</button>
        {bones !== "all" && <button type="button" aria-pressed={colors} className={colors ? lit : quiet} title="Press O" onClick={onColors}>{bones ? "Key parts" : "Origin and insertion"}</button>}
        {onDim && <button type="button" aria-pressed={dim} className={dim ? lit : quiet} title="Press D" onClick={onDim}>Dim the rest</button>}
        {onThrough && <button type="button" aria-pressed={through} className={through ? lit : quiet} onClick={onThrough}>See through</button>}
      </div>
      {colors && !bones && <p className="mt-2 flex flex-wrap gap-x-4 text-sm"><span className="flex items-center gap-2"><Dot c="#ff4a3d" />Origin</span><span className="flex items-center gap-2"><Dot c="#3f8bff" />Insertion</span></p>}
    </div>
  );
}

/** One muscle: what it's called, what it does, where it starts and ends. */
export function MuscleCard({ m, working, onWork, onBack }: { m: Muscle; working: boolean; onWork: () => void; onBack: () => void }) {
  return (
    <div data-testid="muscle-card">
      <button type="button" className={`${link} -ml-3`} onClick={onBack}>‹ Back to the layers</button>
      <h2 className="text-2xl font-bold text-white">{m.name}</h2>
      <p className="mt-1 text-[15px] leading-snug">{m.fibers}</p>
      <dl className="mt-3 space-y-2 text-[15px] leading-snug">
        <div><dt className="text-sm font-semibold text-[#a9cddd]">Action</dt><dd>{m.action}</dd></div>
        <div><dt className="flex items-center gap-2 text-sm font-semibold text-[#ff9a90]"><Dot c="#ff4a3d" />Origin (where it starts)</dt><dd>{m.originSays}</dd></div>
        <div><dt className="flex items-center gap-2 text-sm font-semibold text-[#9cc3ff]"><Dot c="#3f8bff" />Insertion (where it ends)</dt><dd>{m.insertionSays}</dd></div>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" aria-pressed={working} className={working ? lit : quiet} onClick={onWork}>{working ? "Stop" : "Watch it work"}</button>
      </div>
      {working && <p className="mt-2 text-sm text-[#a9cddd]">Drag to look from any side while it moves.</p>}
    </div>
  );
}
const Dot = ({ c }: { c: string }) => <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: c }} />;

export type Checks = { /** What was chosen at each layer's quick check, in order. */ gave: (layer: string) => readonly string[]; answer: (layer: string, choice: string) => void };
/** The practical, offered once every layer is open: what's still to do before it, and the way in. */
export type Ready = { onStart: () => void };
export function LayersCard({ region, open, onOpen, onLook, onPractice, onBody, checks, far, onShow, ready }: { far: boolean; onShow: () => void; region: Region; onBody: () => void; checks: Checks; open: number; onOpen: (n: number) => void; onLook: (muscle: string) => void; onPractice: () => void; ready: Ready | null }) {
  const next = region.layers[open], last = open > 0 ? region.layers[open - 1] : undefined;
  const missed = ready ? region.layers.filter((l) => l.check && l !== last && !isDone(l.check, checks.gave(l.id))) : [];
  return (
    <div>
      <button type="button" className={`${link} -ml-3`} onClick={onBody}>‹ Back to the whole body</button>
      <p className="text-sm text-[#a9cddd]">{region.name}</p>
      <h2 className="text-xl font-bold text-white">{next ? "Peel back the layers" : "Every layer is open"}</h2>
      <p className="mt-1 text-[15px] leading-snug">{next ? "Click the gold handle, or pull it along the arrow. The next layer is in full color." : region.bottom}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {next && <button type="button" title="Press N" className={primaryButtonClass} onClick={() => onOpen(open + 1)}>Peel back: {next.name.toLowerCase()}</button>}
        {open > 0 && <button type="button" title="Press M" className={quiet} onClick={() => onOpen(open - 1)}>Lay it back</button>}
      </div>
      {next && far && <FarSide onShow={onShow} />}
      {last?.check && <QuickCheck key={last.id} check={last.check} gave={checks.gave(last.id)} onAnswer={(c) => checks.answer(last.id, c)} />}
      {missed.map((l) => <QuickCheck key={l.id} check={l.check!} gave={checks.gave(l.id)} onAnswer={(c) => checks.answer(l.id, c)} />)}
      {ready && (
        <PracticalStart ready={ready} asks={stationsIn(region)} about="these muscles" back="the layers" />
      )}
      <p className="mt-4 text-sm font-semibold">Layers, from the outside in</p>
      <ol className="mt-1 grid gap-1.5">
        {region.layers.map((l, i) => (
          <li key={l.id} className={`flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 ${i === open ? "bg-[#12293c]" : ""}`}>
            <span className={i < open ? "text-[#8fb4c6]" : "font-semibold text-white"}>{i + 1}. {l.name}{i < open && <span className="text-sm"> (open)</span>}</span>
            {l.muscle && <button type="button" className={`${link} -mr-3 whitespace-nowrap`} aria-label={`Look closer at the ${l.name}`} onClick={() => onLook(l.muscle!)}>Look closer</button>}
          </li>
        ))}
      </ol>
      <button type="button" className={`${quiet} mt-3 w-full`} onClick={onPractice}>Practice these muscles</button>
    </div>
  );
}

export const PracticalStart = ({ ready, asks, about, back }: { ready: Ready; /** How many questions. */ asks: number; about: string; back: string }) => (
  <section aria-label="Lab practical" className="mt-4 rounded-xl bg-[#12293c] p-3">
    <p className="font-semibold text-white">Lab practical</p>
    <p className="mt-0.5 text-[15px] leading-snug">{asks === 1 ? "One question" : `${asks === 10 ? "Ten" : asks} questions`} on {about}, with no labels and no hints. Once you start, you can’t go back to {back}.</p>
    <button type="button" className={`${primaryButtonClass} mt-2`} onClick={ready.onStart} data-testid="practical-start">Start the lab practical</button>
  </section>
);

/** What's asked about is on the side that isn't seen now. The view only moves when the student says so. */
export const FarSide = ({ onShow }: { onShow: () => void }) => <p className="mt-3 flex flex-wrap items-center gap-x-2 rounded-lg bg-[#12293c] px-3 py-1 text-[15px]">It’s on the other side.<button type="button" className={`${link} -mx-1`} onClick={onShow}>Show me</button></p>;

export const isDone = (check: Check, gave: readonly string[]) => gave.includes(check.choices[0]) || gave.length >= TRIES;
/** One quick question on the way. It never stands in the way: the next layer can be peeled without it. */
export function QuickCheck({ check, gave, onAnswer }: { check: Check; gave: readonly string[]; onAnswer: (choice: string) => void }) {
  const order = useMemo(() => [...check.choices].sort((a, b) => a.localeCompare(b)), [check]);
  const right = check.choices[0], got = gave.includes(right);
  return (
    <section aria-label="Quick check" data-testid="quick-check" className="mt-4 rounded-xl bg-[#12293c] p-3">
      <p className="text-sm font-semibold text-[#ffd98a]">Quick check</p>
      <p className="mt-0.5 text-[15px] font-semibold leading-snug text-white">{check.ask}</p>
      {isDone(check, gave) ? <p aria-live="polite" className={`mt-2 font-semibold ${got ? "text-[#6fe9ab]" : "text-[#ffb27a]"}`}>{got ? "✓ " : "The answer: "}{right}</p>
        : (
          <>
            <p role="status" className="text-[15px] text-[#ffd98a]">{gave.length ? `Not quite. ${check.clue}` : ""}</p>
            <div className="mt-2 grid gap-2">{order.map((c) => <button key={c} type="button" disabled={gave.includes(c)} className={`${quiet} text-left disabled:line-through disabled:opacity-60`} onClick={() => onAnswer(c)}>{c}</button>)}</div>
          </>
        )}
    </section>
  );
}
/** What's said about an answer to a quick check. */
export const checkSays = (check: Check, before: readonly string[], choice: string): [string, Mood] =>
  choice === check.choices[0] ? [check.right, "excited"] : before.length + 1 < TRIES ? [`Not quite. ${check.clue}`, "worried"] : [check.right.replace("Right!", `It’s “${low(check.choices[0])}”.`), "thinking"];

/** The whole body on the table: where to go in. */
export function BodyCard({ regions, onRegion, sex, shown, onSex }: { /** The regions offered. */ regions: readonly Region[]; onRegion: (id: string) => void; /** The body that's chosen, and the one on the table: another one may still be loading. */ sex: Sex; shown: Sex; onSex: (s: Sex) => void }) {
  return (
    <div>
      <h2 className="text-xl font-bold text-white">{regions.length > 1 ? "Choose where to look" : "The whole body"}</h2>
      <p className="mt-1 text-[15px] leading-snug">{regions.length > 1 ? "Click a part of the body, or choose it here." : `Click ${low(regions[0].name)} on the body, or choose it here.`} You can come back to the whole body at any time.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Body">
        {(["male", "female"] as const).map((s) => <button key={s} type="button" aria-pressed={sex === s} className={sex === s ? lit : quiet} onClick={() => onSex(s)}>{s === "male" ? "Male" : "Female"}</button>)}
        {sex !== shown && <span role="status" className="text-sm text-[#a9cddd]">Loading…</span>}
      </div>
      <div className="mt-3 grid gap-2">{regions.map((r) => <button key={r.id} type="button" className={`${quiet} text-left`} onClick={() => onRegion(r.id)}>{r.name}</button>)}</div>
    </div>
  );
}

const SKILLS: { id: Skill; name: string }[] = [{ id: "name", name: "Names" }, { id: "action", name: "Actions" }, { id: "origin", name: "Origins" }, { id: "insertion", name: "Insertions" }];
const BONE_SKILLS: { id: Skill; name: string }[] = [{ id: "bone", name: "Bones" }, { id: "part", name: "Key parts" }, { id: "job", name: "What’s at each part" }];
const skillsOf = (r: Region) => (r.set ? BONE_SKILLS : SKILLS);
/** A round of practice on a set of bones is at most this long; the next one carries on with others. */
const ROUND = 12;
const thingsFor = (r: Region, s: Skill) => (s === "bone" ? bonesIn(r).map((b) => b.id) : partsOf(r).filter((p) => s === "job" || !p.bone).map((p) => p.id));
/** The questions of a round: the skills in turn, and never in the order of the card. */
function boneRound(region: Region, on: readonly Skill[], round: number): Ask[] {
  const list: Ask[] = [], most = Math.min(ROUND, roundSize(region, on));
  const lists = BONE_SKILLS.filter((s) => on.includes(s.id)).map((s, k) => { const all = thingsFor(region, s.id), n = all.length, step = [7, 5, 3, 1].find((x) => n % x)!; return { skill: s.id, all: all.map((_, i) => all[((i + (round - 1) * ROUND + k * 2) * step) % n]) }; });
  for (let i = 0; list.length < most; i += 1) for (const l of lists) if (list.length < most && i < l.all.length) list.push({ skill: l.skill, muscle: l.all[i] });
  return list;
}
const roundSize = (r: Region, on: readonly Skill[]) => (r.set ? Math.min(ROUND, on.reduce((n, s) => n + thingsFor(r, s).length, 0)) : on.length * r.muscles.length);
/** What a question asks, and its answer. */
function titleOf(region: Region, skill: Skill, id: string, unnamed: boolean): string {
  // One bone of a group is in gold, with the rest of the group round it.
  const thing = region.set && boneThing(region, id), inGroup = !!thing && !("parts" in thing) && !!thing.bone;
  if (inGroup && skill !== "job") return thing.many ? "What are the gold bones called?" : "What is the gold bone called?";
  if (skill === "bone") return thing!.many ? "What are these bones called?" : "What is this bone called?";
  if (skill === "part") return "What is the gold part called?";
  if (skill === "job") return `What’s true of the ${low(boneThing(region, id).name)}?`;
  const name = low(region.muscles.find((m) => m.id === id)!.name);
  return { name: "What is this muscle called?", action: unnamed ? "What does this muscle do?" : `What does the ${name} do?`, origin: `Where does the ${name} start?`, insertion: `Where does the ${name} end?` }[skill];
}
function answerOf(region: Region, skill: Skill, id: string): string {
  if (region.set) return skill === "job" ? partsOf(region).find((p) => p.id === id)!.job : boneThing(region, id).name;
  const m = region.muscles.find((x) => x.id === id)!;
  return skill === "name" ? m.name : skill === "action" ? m.action : skill === "origin" ? m.originSays : m.insertionSays;
}
/** A question about a bone: that bone in the hand, and the part that's asked about in gold. */
const boneLook = (region: Region, skill: Skill, id: string, names: boolean): Look => ({ view: "bone", bone: boneOf(region, id)!.id, lit: region.set!.some((b) => b.id === id) ? null : id, parts: false, names });
type Ask = { skill: Skill; muscle: string };
type Mark = "first" | "second" | "told";

/** Practice, one question at a time. What's on the table follows the question. */
export function usePractice(region: Region, say: Say, work: (muscle: string) => void, finished: (right: number, asked: number) => void) {
  const [on, setOn] = useState<Skill[]>(() => [...SKILLS, ...BONE_SKILLS].map((s) => s.id));
  const [asks, setAsks] = useState<Ask[] | null>(null);
  const [at, setAt] = useState(0);
  const [round, setRound] = useState(1);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [missed, setMissed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [done, setDone] = useState<Mark | null>(null);
  const ask = asks?.[at] ?? null, m = (ask && region.muscles.find((x) => x.id === ask.muscle)) ?? null;
  const begin = () => {
    if (region.set) { setAsks(boneRound(region, on, round)); setRound((n) => n + 1); setAt(0); setMarks([]); return clear(); }
    // Each muscle in turn, starting with another one each time, and never in the order of the layers.
    const n = region.muscles.length, jump = n % 3 ? 3 : n % 5 ? 5 : 7;
    const turned = region.muscles.map((_, i) => region.muscles[(i * jump + round) % n]);
    const list = turned.flatMap((x) => SKILLS.filter((s) => on.includes(s.id)).map((s) => ({ skill: s.id, muscle: x.id })));
    setRound((n) => n + 1); setAsks(list); setAt(0); setMarks([]); clear();
  };
  const clear = () => { setMissed(false); setNote(null); setDone(null); };
  const finish = (mark: Mark, why: string) => { setDone(mark); setNote(null); setMarks((l) => [...l, mark]); say(why, mark === "told" ? "thinking" : "excited"); };
  const right = (mark: Mark) => {
    if (!ask) return;
    const yes = mark === "told" ? "Here it is. " : "Right! ";
    if (region.set) {
      const x = boneThing(region, ask.muscle);
      return finish(mark, `${yes}${x.name}. ${"says" in x ? x.says : `${x.job}.`}`);
    }
    if (!m) return;
    if (ask.skill === "name") finish(mark, `${yes}${m.name}. ${m.fibers}`);
    if (ask.skill === "action") { work(m.id); finish(mark, `${yes}${m.action}`); }
    if (ask.skill === "origin") finish(mark, `${yes}It starts at: ${low(m.originSays)}.`);
    if (ask.skill === "insertion") finish(mark, `${yes}It ends at: ${low(m.insertionSays)}.`);
  };
  const wrong = (clue: string) => { if (missed) return right("told"); setMissed(true); setNote(`Not quite. ${clue}`); };
  const mark = (): Mark => (missed ? "second" : "first");
  const typed = (t: string) => {
    if (!ask || done) return;
    if (!t.trim()) return setNote("Type a name first.");
    const r = !m ? nearBone(region, ask.muscle, t) : near(t, [m.name, ...m.also], region.muscles.filter((x) => x.id !== m.id).flatMap((x) => [x.name, ...x.also]));
    if (r === "right") return right(mark());
    if (r === "spelling") return setNote("So close: check the spelling. This doesn’t count as a try.");
    if (m) return wrong(m.fibers);
    const x = boneThing(region, ask.muscle);
    wrong("says" in x ? x.says : `${x.job}.`);
  };
  /** What's at a part of a bone. */
  const chose = (id: string) => { if (!ask || done) return; if (id === ask.muscle) right(mark()); else wrong(`Look at where it sits on the ${low(boneOf(region, ask.muscle)!.name)}, and what would be next to it.`); };
  const acted = (id: string) => { if (!m || done) return; if (doesTheSame(region, id, m.id)) right(mark()); else wrong("Think about which way its fibers run, and what they pull closer."); };
  const placed = (id: string) => {
    if (!m || !ask || done || (ask.skill !== "origin" && ask.skill !== "insertion")) return;
    const mine = ask.skill === "origin" ? m.origin : m.insertion, other = ask.skill === "origin" ? m.insertion : m.origin;
    if (mine.includes(id)) return right(mark());
    wrong(other.includes(id) ? `That’s where it ${ask.skill === "origin" ? "ends. The origin is the end that stays put" : "starts. The insertion is the end that gets pulled"}.` : m.fibers);
  };
  const look: Look | null = ask && region.set ? boneLook(region, ask.skill, ask.muscle, !!done) : !m || !ask ? null
    : ask.skill === "name" || ask.skill === "action" ? { view: "alone", muscle: m.id, ends: false, through: false, names: !!done || ask.skill !== "name" }
    : { view: "places", origin: ask.skill === "origin", chosen: done ? (ask.skill === "origin" ? m.origin : m.insertion) : [] };
  return { on, setOn, asks, at, ask, m, marks, note, setNote, done, look, begin, typed, acted, placed, chose, next: () => { if (asks && at + 1 === asks.length) finished(marks.filter((x) => x !== "told").length, asks.length); setAt((i) => i + 1); clear(); }, stop: () => { setAsks(null); clear(); } };
}

export function PracticeCard({ region, p, onBack, far, onShow }: { far: boolean; onShow: () => void; region: Region; p: ReturnType<typeof usePractice>; onBack: () => void }) {
  const [text, setText] = useState("");
  const actions = useMemo(() => actionsOf(region), [region]);
  const back = <button type="button" className={`${link} -ml-3`} onClick={() => { setText(""); p.stop(); onBack(); }}>‹ Back to {region.set ? "the bones" : "the layers"}</button>;
  const skills = skillsOf(region), on = p.on.filter((s) => skills.some((x) => x.id === s));
  if (!p.asks) return (
    <div>
      {back}
      <h2 className="text-xl font-bold text-white">Practice</h2>
      <p className="mt-1 text-[15px]">Choose what to practice. You get two tries at each question.</p>
      <div className="mt-3 flex flex-wrap gap-2">{skills.map((s) => <button key={s.id} type="button" aria-pressed={p.on.includes(s.id)} className={p.on.includes(s.id) ? lit : quiet} onClick={() => p.setOn((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]))}>{s.name}</button>)}</div>
      <button type="button" disabled={!on.length} className={`${primaryButtonClass} mt-4`} onClick={p.begin}>{on.length ? `Start: ${roundSize(region, on)} questions` : "Choose at least one"}</button>
    </div>
  );
  if (!p.ask) {
    const good = p.marks.filter((x) => x !== "told").length;
    return (
      <div aria-live="polite">
        <h2 className="text-2xl font-bold text-white">{good} of {p.asks.length} right</h2>
        {region.set && <ul className="mt-3 grid gap-2">{p.asks.map((a, i) => <li key={`${a.skill} ${a.muscle}`} className="flex justify-between gap-3 text-[15px]"><span><b className="font-semibold text-white">{boneThing(region, a.muscle).name}</b>{a.skill === "job" ? ": what’s there" : ""}</span><Went mark={p.marks[i]} /></li>)}</ul>}
        <ul className="mt-3 grid gap-3">{region.muscles.map((m) => (
          <li key={m.id}><p className="font-semibold text-white">{m.name}</p>
            {p.asks!.map((a, i) => a.muscle === m.id && <p key={a.skill} className="flex justify-between gap-3 text-[15px]"><span>{NAMED[a.skill]}</span><Went mark={p.marks[i]} /></p>)}
          </li>))}</ul>
        <button type="button" className={`${primaryButtonClass} mt-4`} onClick={p.begin}>Practice again</button>
        <div>{back}</div>
      </div>
    );
  }
  const { ask } = p;
  const answer = answerOf(region, ask.skill, ask.muscle), title = titleOf(region, ask.skill, ask.muscle, false);
  return (
    <div data-testid="question" data-skill={ask.skill} data-muscle={ask.muscle}>
      <p className="text-sm text-[#a9cddd]">Question {p.at + 1} of {p.asks.length}{ask.skill === "origin" ? ": origin" : ask.skill === "insertion" ? ": insertion" : ""}</p>
      <h2 className="text-xl font-bold text-white" id="ask">{title}</h2>
      {far && <FarSide onShow={onShow} />}
      {p.done ? (
        <div aria-live="polite">
          <p className={`mt-2 text-lg font-bold leading-snug ${p.done === "told" ? "text-[#ffb27a]" : "text-[#6fe9ab]"}`}>{p.done === "told" ? "" : "✓ "}{answer}</p>
          <button type="button" autoFocus className={`${primaryButtonClass} mt-4`} onClick={() => { setText(""); p.next(); }}>{p.at + 1 < p.asks.length ? "Next question" : "See how it went"}</button>
        </div>
      ) : (
        <>
          <p role="status" className="mt-1 min-h-6 text-[15px] leading-snug text-[#ffd98a]">{p.note}</p>
          {isTyped(ask.skill) && (
            <form onSubmit={(e) => { e.preventDefault(); p.typed(text); }}>
              <input id="muscle" aria-labelledby="ask" className={inputLook} value={text} onChange={(e) => { setText(e.target.value); p.setNote(null); }} autoComplete="off" autoCapitalize="off" spellCheck={false} />
              <button type="submit" className={`${primaryButtonClass} mt-2`}>Check</button>
            </form>
          )}
          {ask.skill === "job" && <div className="mt-1 grid gap-2">{jobsFor(region, ask.muscle).map((x) => <button key={x.id} type="button" data-answer={x.id} className={`${quiet} text-left`} onClick={() => p.chose(x.id)}>{x.job}</button>)}</div>}
          {ask.skill === "action" && <div className="mt-1 grid gap-2">{actions.map((x) => <button key={x.id} type="button" data-answer={x.id} className={`${quiet} text-left`} onClick={() => p.acted(x.id)}>{x.action}</button>)}</div>}
          {(ask.skill === "origin" || ask.skill === "insertion") && (
            <>
              <p className="text-[15px]">Click a gold place on the bones, or choose it here. If it has more than one, any of them counts.{region.back ? " “Flip the body” shows its back." : ""}</p>
              <div className="mt-2 flex flex-wrap gap-2">{region.places.map((x) => <button key={x.id} type="button" data-answer={x.id} className={quiet} onClick={() => p.placed(x.id)}>{x.name}</button>)}</div>
            </>
          )}
        </>
      )}
      {!p.done && <button type="button" className={`${link} -ml-3 mt-2`} onClick={() => { setText(""); p.stop(); }}>Stop practicing</button>}
    </div>
  );
}

const NAMED: Record<Skill, string> = { name: "Name", action: "Action", origin: "Origin", insertion: "Insertion", bone: "Bone", part: "Key part", job: "What’s there" };
const Went = ({ mark }: { mark: Mark }) => <span className={`shrink-0 ${mark === "told" ? "text-[#ffb27a]" : "text-[#6fe9ab]"}`}>{{ first: "first try", second: "second try", told: "practice this" }[mark]}</span>;

/** What the lab practical shows for a question: the muscle, unnamed; or the gold places on the bones. */
export function stationLook(region: Region, s: Station, answer: string | undefined): Look {
  if (region.set) return boneLook(region, s.skill, s.muscle, false);
  if (s.skill === "name" || s.skill === "action") return { view: "alone", muscle: s.muscle, ends: false, through: false, names: false };
  return { view: "places", origin: s.skill === "origin", chosen: answer ? [answer] : [] };
}
const SHORT: Record<Skill, string> = { name: "Name the muscle", action: "What the muscle does", origin: "Origin", insertion: "Insertion", bone: "Name the bone", part: "Name the gold part", job: "What’s true" };

/** The lab practical: one question at a time, no labels and no hints; then a look over the answers, and Hand in. */
export function PracticalCard({ region, stations, at, answers, onAnswer, onGo, onHandIn, far, onShow }: {
  region: Region; stations: readonly Station[]; /** The question it's on; past the last one, the look over. */ at: number; answers: Readonly<Record<string, string>>;
  onAnswer: (id: string, answer: string) => void; onGo: (at: number) => void; onHandIn: () => void; far: boolean; onShow: () => void;
}) {
  const actions = useMemo(() => actionsOf(region), [region]);
  const s = stations[at];
  if (!s) {
    const blank = stations.filter((x) => !answers[x.id]?.trim()).length;
    return (
      <div data-testid="practical-review">
        <h2 className="text-xl font-bold text-white">Your answers</h2>
        <p className={`mt-1 text-[15px] leading-snug ${blank ? "text-[#ffd98a]" : ""}`}>{blank ? `${blank} ${blank === 1 ? "question isn’t" : "questions aren’t"} answered yet. ` : ""}Click a question to change your answer. After you hand in, you’ll see how you did.</p>
        <ol className="mt-3 grid gap-1.5">
          {stations.map((x, i) => {
            const of = x.skill === "origin" || x.skill === "insertion" || x.skill === "job" ? ` of the ${low((region.set ? boneThing(region, x.muscle) : region.muscles.find((y) => y.id === x.muscle)!).name)}` : "", gave = gaveInWords(region, x, answers[x.id]?.trim());
            return (
              <li key={x.id}>
                <button type="button" className={`${quiet} w-full text-left`} onClick={() => onGo(i)}>
                  <span className="block text-[#a9cddd]">{i + 1}. {SHORT[x.skill]}{of}</span>
                  <span className={gave ? "text-white" : "text-[#ffd98a]"}>{gave ?? "Not answered yet"}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-4"><HandInButton onClick={onHandIn} /></div>
      </div>
    );
  }
  const answer = answers[s.id] ?? "", title = titleOf(region, s.skill, s.muscle, true);
  const choice = (id: string, text: string, wide: boolean) => <button key={id} type="button" aria-pressed={answer === id} data-answer={id} className={`${answer === id ? lit : quiet} ${wide ? "text-left" : ""}`} onClick={() => onAnswer(s.id, id)}>{text}</button>;
  return (
    <div data-testid="station" data-station={at + 1}>
      <p className="text-sm text-[#a9cddd]">Lab practical, question {at + 1} of {stations.length}{s.skill === "origin" ? ": origin" : s.skill === "insertion" ? ": insertion" : ""}</p>
      <h2 className="text-xl font-bold text-white" id="ask">{title}</h2>
      {far && <FarSide onShow={onShow} />}
      {isTyped(s.skill) && (
        <form className="mt-2" onSubmit={(e) => { e.preventDefault(); onGo(at + 1); }}>
          <input key={s.id} aria-labelledby="ask" className={inputLook} value={answer} maxLength={MAX_ANSWER} onChange={(e) => onAnswer(s.id, e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          <p className="mt-1 text-sm text-[#a9cddd]">A small slip in spelling still counts.</p>
        </form>
      )}
      {s.skill === "job" && <div className="mt-2 grid gap-2">{jobsFor(region, s.muscle).map((x) => choice(x.id, x.job, true))}</div>}
      {s.skill === "action" && <div className="mt-2 grid gap-2">{actions.map((x) => choice(x.id, x.action, true))}</div>}
      {(s.skill === "origin" || s.skill === "insertion") && (
        <>
          <p className="mt-1 text-[15px]">Click a gold place on the bones, or choose it here. If it has more than one, any of them counts.{region.back ? " “Flip the body” shows its back." : ""}</p>
          <div className="mt-2 flex flex-wrap gap-2">{region.places.map((x) => choice(x.id, x.name, false))}</div>
        </>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {at > 0 && <button type="button" className={quiet} onClick={() => onGo(at - 1)}>Back</button>}
        <button type="button" className={primaryButtonClass} onClick={() => onGo(at + 1)} data-testid="station-next">{at + 1 < stations.length ? (answer.trim() ? "Next question" : "Skip for now") : "Look over your answers"}</button>
      </div>
    </div>
  );
}
