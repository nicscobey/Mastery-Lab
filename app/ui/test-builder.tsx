"use client";

import { plainText } from "@/lib/question-pictures";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { NOT_REACHED, reach } from "@/app/ui/reach";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { QuestionEditor } from "@/app/ui/question-editor";
import { KindChooser } from "@/app/ui/question-types";
import { useToast } from "@/app/ui/toast";
import { ChangeTag, useHold, useOpenWork } from "@/app/ui/open-work";
import { correctLabel } from "@/lib/class-units";
import { listChanges, type ListEntry } from "@/lib/open-work";
import { questionEditPath, skillPath } from "@/lib/paths";
import { isGraded } from "@/lib/graded-answers";
import { KIND_LABEL, type QuestionKind } from "@/lib/question-types";
import { saveTestItems } from "@/lib/test-actions";
import {
  MAX_DRAW,
  moveItem,
  pointsLabel,
  pointsProblem,
  questionCount,
  questionsLabel,
  randomBlockProblem,
  totalPoints,
  type BuilderItem,
} from "@/lib/test-rules";
import { RELOAD, SIGNED_OUT } from "@/lib/db-errors";
import type { BuilderQuestion, BuilderSkill, PoolQuestion, SkillQuestion } from "@/lib/tests";
import { canDraw, drawGroups, poolSize } from "@/lib/passage-draw";

// The assessment's Questions tab: its questions in order, and "+ Add
// question" under them (docs/review/question-types.md, part 4). That asks
// for a kind, then shows the question editor across the whole tab; or picks
// questions from the class's skills, or a random block. Every change to the
// list saves the whole list in one RPC.

const OWN = "Only on this assessment";

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {children}
    </p>
  );
}

type Units = { id: string; title: string }[];

export function TestQuestions({
  courseId,
  teacherId,
  testId,
  ownSkillId,
  items: savedItems,
  questions,
  skills,
  units,
  heldHere,
  locked,
  word,
  feedbackDefault,
}: {
  courseId: string;
  /** The teacher's own folder for new pictures. */
  teacherId: string;
  testId: string;
  ownSkillId: string;
  items: BuilderItem[];
  questions: BuilderQuestion[];
  skills: BuilderSkill[];
  units: Units;
  heldHere: string[];
  /** A student has started, or the test is archived. */
  locked: boolean;
  /** "quiz", "test"… */
  word: string;
  /** The class starts new questions with feedback for each answer on. */
  feedbackDefault: boolean;
}) {
  // The page brings the questions on its list, and what its random blocks draw from. All it has brought is kept, with the
  // skills chosen under "+ Add question": an Undo, or a change that waits, can name a question the page's list no longer has.
  const [seen, setSeen] = useState(() => withPage(NOTHING_SEEN, questions, skills));
  const [seenOn, setSeenOn] = useState(questions);
  if (questions !== seenOn) {
    setSeenOn(questions);
    setSeen(withPage(seen, questions, skills));
  }
  const questionFor = seen.questions;
  const onSkill = (skillId: string, list: SkillQuestion[]) =>
    setSeen((was) => ({ questions: new Map([...was.questions, ...list.map((q) => [q.id, q] as const)]), pools: new Map(was.pools).set(skillId, list) }));
  const skillTitle = new Map(skills.map((s) => [s.id, s.title]));
  skillTitle.set(ownSkillId, OWN);
  // Once students can open it, the list waits for Save changes. `written`: a question made just now, not on this page's list yet.
  const written = useRef<{ id: string; prompt: string } | null>(null);
  const [justWritten, setJustWritten] = useState<{ id: string; prompt: string } | null>(null);
  const work = useOpenWork();
  const hold = useHold<BuilderItem[]>({
    key: "items",
    op: "items",
    parts: true,
    saved: savedItems,
    send: (v) => v,
    read: (sent) => sent as BuilderItem[],
    lines: (was, now) => {
      const entries = (list: BuilderItem[]): ListEntry[] =>
        list.map((i) =>
          i.kind === "question"
            ? {
                id: i.questionId,
                name: plainText(questionFor.get(i.questionId)?.prompt ?? (written.current?.id === i.questionId ? written.current.prompt : "A question")),
                detail: pointsLabel(i.points),
              }
            : { id: `random:${i.objectiveId}`, name: `Random from ${skillTitle.get(i.objectiveId) ?? "a skill"}`, detail: `${questionsLabel(i.count)}, ${pointsLabel(i.points)} each` },
        );
      return listChanges("Question", entries(was), entries(now));
    },
  });
  // The list as last saved, and as shown (ahead of the server while saving, or with changes that wait).
  const [items, setItems] = useState(hold.start);
  const [base, setBase] = useState(savedItems);
  // While changes wait, the list stays as it is here. Once they're saved, it shows another window's too.
  if (savedItems !== base && !hold.edit) {
    setBase(savedItems);
    setItems(savedItems);
  }
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // The list on screen now, for an Undo pressed later too.
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  });
  const save = (next: BuilderItem[]) => {
    // The list this change was made on. One added elsewhere since stays (lib/keep-newer.ts).
    const was = latest.current;
    setItems(next);
    setError(null);
    if (hold.put(next, was)) return;
    startTransition(async () => {
      const result = await reach(saveTestItems(courseId, testId, next, was));
      if (result?.error) {
        setError(result.error);
        setItems(base);
      }
    });
  };

  const held = new Set(heldHere);
  const picked = new Set(items.filter((i) => i.kind === "question").map((i) => i.questionId));
  const blocks = new Set(items.filter((i) => i.kind === "random").map((i) => i.objectiveId));
  // Each group's size: a passage's questions are drawn together (passage-draw).
  const sizes = (from: PoolQuestion[]): number[] =>
    drawGroups(from.filter((q) => !q.held && !picked.has(q.id)), (q) => q.passageId).map((g) => g.length);
  const toast = useToast();
  // The questions just added: highlighted until the next change.
  const [fresh, setFresh] = useState<string[]>([]);
  const [adding, setAdding] = useState<null | "kind" | "pick" | "random" | "points" | { write: QuestionKind; n: number }>(null);
  const place = useRef<HTMLDivElement>(null);
  const writing = typeof adding === "object" && adding !== null;
  useEffect(() => {
    if (writing) place.current?.scrollIntoView({ block: "start" });
  }, [writing]);

  const add = (more: BuilderItem[]) => {
    save([...items, ...more]);
    setAdding(null);
    setFresh(more.map(itemKey));
  };
  const onMade = (question: { id: string; prompt: string; points: number }, again: boolean, problem?: string) => {
    written.current = question;
    setJustWritten(question);
    const next = items.some((i) => itemKey(i) === question.id) ? items : [...items, { kind: "question" as const, questionId: question.id, points: question.points }];
    if (work?.holding) save(next);
    else setItems(next);
    setFresh([question.id]);
    setError(problem ?? null);
    setAdding(again ? "kind" : null);
    if (!problem) {
      toast({
        message: `Question ${next.length} added.`,
        undo: () => save(latest.current.filter((i) => itemKey(i) !== question.id)),
      });
    }
  };

  if (writing) {
    return (
      <div ref={place} className="scroll-mt-40">
        <section aria-labelledby="new-question" className="panel mx-auto max-w-4xl">
          <div className="bar px-5 py-4">
            <h2 id="new-question" className="text-xl font-bold">
              New question
            </h2>
          </div>
          <div className="px-5 py-5">
            <QuestionEditor
              key={adding.n}
              kind={adding.write}
              questionId={null}
              courseId={courseId}
              objectiveId={ownSkillId}
              objectives={[]}
              status={null}
              feedbackDefault={feedbackDefault}
              teacherId={teacherId}
              test={{ testId, word, skills, units, held: Boolean(work?.holding), onMade, onCancel: () => setAdding(null) }}
            />
          </div>
        </section>
      </div>
    );
  }

  return (
    <div aria-busy={pending}>
      <section aria-labelledby="test-questions" className="min-w-0 panel">
        <div className="flex flex-wrap items-center justify-between gap-2 bar px-5 py-4">
          <h2 id="test-questions" className="text-xl font-bold">
            Questions
          </h2>
          <span className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-600" data-testid="test-totals">
              {questionsLabel(questionCount(items))} · {pointsLabel(totalPoints(items))}
              <span role="status" className="ml-2 text-slate-500">
                {pending ? "Saving…" : ""}
              </span>
            </span>
            {!locked && items.length > 1 && (
              <button type="button" className="btn btn-small btn-plain" onClick={() => setAdding("points")}>
                Set all points…
              </button>
            )}
          </span>
        </div>
        {error && (
          <div className="px-5 pt-4">
            <Alert>{error}</Alert>
          </div>
        )}
        {items.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-600">No questions yet.</p>
        ) : (
          <ol className="divide-y divide-slate-100">
            {items.map((item, index) => {
              const question = item.kind === "question" ? questionFor.get(item.questionId) : undefined;
              const skillId = item.kind === "random" ? item.objectiveId : (question?.objectiveId ?? "");
              return (
                <ItemRow
                  key={itemKey(item)}
                  no={questionNumber(items, index)}
                  item={item}
                  prompt={question?.prompt ?? (item.kind === "question" && justWritten?.id === item.questionId ? justWritten.prompt : "A question")}
                  question={question}
                  skillTitle={skillTitle.get(skillId) ?? ""}
                  editHref={question ? questionEditPath(courseId, question.objectiveId, question.id, `test.${testId}`) : null}
                  pool={item.kind === "random" ? sizes(seen.pools.get(item.objectiveId) ?? []) : []}
                  held={item.kind === "question" && held.has(item.questionId)}
                  locked={locked}
                  fresh={fresh.includes(itemKey(item))}
                  first={index === 0}
                  last={index === items.length - 1}
                  onMove={(direction) => save(moveItem(items, index, direction))}
                  onRemove={() => save(items.filter((_, i) => i !== index))}
                  onChange={(next) => save(items.map((x, i) => (i === index ? next : x)))}
                  tag={<ChangeTag edit={hold.edit} id={itemKey(item)} />}
                />
              );
            })}
          </ol>
        )}
        {locked ? (
          <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-600">
            The questions are locked: students have started this {word}, and each student&rsquo;s paper is fixed when they start.
          </p>
        ) : (
          <div className="border-t border-slate-100 px-5 py-4">
            <button type="button" className={items.length === 0 ? primaryButtonClass : secondaryButtonClass} aria-haspopup="dialog" onClick={() => setAdding("kind")} data-testid="add-question">
              + Add question
            </button>
          </div>
        )}
      </section>

      {adding === "kind" && (
        <KindChooser title="Add a question" onClose={() => setAdding(null)} onPick={(kind) => setAdding({ write: kind, n: items.length })}>
          <section aria-labelledby="have-questions" className="border-t border-slate-200 pt-4">
            <h3 id="have-questions" className="font-semibold text-slate-900">
              Or use questions you already have
            </h3>
            <div className="mt-2 flex flex-wrap gap-3">
              <button type="button" className={secondaryButtonClass} onClick={() => setAdding("pick")}>
                Pick from a skill
              </button>
              <button type="button" className={secondaryButtonClass} onClick={() => setAdding("random")}>
                Random from a skill
              </button>
            </div>
          </section>
        </KindChooser>
      )}
      {adding === "pick" && (
        <PopUp title="Pick from a skill" onClose={() => setAdding(null)} testId="pick-questions">
          <PickQuestions courseId={courseId} skills={skills} picked={picked} onSkill={onSkill} onAdd={add} />
        </PopUp>
      )}
      {adding === "random" && (
        <PopUp title="Random from a skill" onClose={() => setAdding(null)} testId="random-questions">
          <RandomBlock courseId={courseId} skills={skills} blocks={blocks} sizes={sizes} onSkill={onSkill} onAdd={add} />
        </PopUp>
      )}
      {adding === "points" && (
        <AllPoints
          onClose={() => setAdding(null)}
          onSet={(points) => {
            save(items.map((i) => ({ ...i, points })));
            setAdding(null);
          }}
        />
      )}
    </div>
  );
}

type Seen = { questions: Map<string, BuilderQuestion>; pools: Map<string, PoolQuestion[]> };
const NOTHING_SEEN: Seen = { questions: new Map(), pools: new Map() };

/** What's been seen, with what the page has now. */
function withPage(seen: Seen, questions: BuilderQuestion[], skills: BuilderSkill[]): Seen {
  return {
    questions: new Map([...seen.questions, ...questions.map((q) => [q.id, q] as const)]),
    pools: new Map([...seen.pools, ...skills.flatMap((s) => (s.pool ? [[s.id, s.pool] as const] : []))]),
  };
}

const itemKey = (i: BuilderItem) => (i.kind === "question" ? i.questionId : `random:${i.objectiveId}`);

/** "4", or "4 to 6" for a random block: as students' papers number them. */
function questionNumber(items: BuilderItem[], index: number): string {
  const before = questionCount(items.slice(0, index));
  const item = items[index];
  const n = item.kind === "random" ? item.count : 1;
  return n > 1 ? `${before + 1} to ${before + n}` : String(before + 1);
}

/** "Set all points…": the same points for every question. */
function AllPoints({ onSet, onClose }: { onSet: (points: number) => void; onClose: () => void }) {
  const id = useId();
  const [value, setValue] = useState("1");
  const problem = pointsProblem(Number(value));
  return (
    <PopUp
      title="Set all points"
      size="question"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={problem !== null} onClick={() => onSet(Number(value))}>
            Set points
          </button>
        </>
      }
    >
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        Points for each question
      </label>
      <input id={id} type="number" min={0.01} max={100} step="any" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} w-24`} />
      {problem && value !== "" && <Alert>{problem}</Alert>}
    </PopUp>
  );
}

function ItemRow({
  no,
  item,
  prompt,
  question,
  editHref,
  skillTitle,
  pool,
  held,
  locked,
  fresh,
  first,
  last,
  onMove,
  onRemove,
  onChange,
  tag,
}: {
  no: string;
  item: BuilderItem;
  prompt: string;
  /** Its editor; null while it can't be edited from here. */
  editHref: string | null;
  question?: BuilderQuestion;
  skillTitle: string;
  /** For a random block: the skill's questions it can draw from, as each passage group's size. */
  pool: number[];
  held: boolean;
  locked: boolean;
  fresh: boolean;
  first: boolean;
  last: boolean;
  onMove: (direction: "up" | "down") => void;
  onRemove: () => void;
  onChange: (next: BuilderItem) => void;
  /** "New" or "Changed", while its change waits. */
  tag: React.ReactNode;
}) {
  const label =
    item.kind === "random" ? `${item.count} random from ${skillTitle}` : plainText(prompt);
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm ${fresh ? "bg-accent-50" : ""}`} data-testid="test-item">
      <span className="min-w-6 shrink-0 font-semibold text-slate-600 tabular-nums">{no}</span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-slate-900">{label}</span>
        {tag}
        {fresh && <span className="text-sm font-semibold text-accent-800"> Just added</span>}
        {question && (
          <span className="block text-xs text-slate-600">
            {KIND_LABEL[question.answerType]}
            {skillTitle && ` · ${skillTitle}`}
          </span>
        )}
        <span className="block text-xs text-slate-500">
          {item.kind === "random"
            ? `Each student gets ${questionsLabel(item.count)} drawn from ${questionsLabel(poolSize(pool))}.`
            : question?.status === "draft"
              ? "Draft: activate it on its skill page before publishing"
              : held
                ? "Held out of practice until this assessment closes"
                : question?.passage
                  ? `With its passage: ${question.passage}`
                  : null}
          {item.kind === "random" && pool.some((g) => g > 1) && " A passage’s questions come together."}
        </span>
        {item.kind === "random" && !locked && (item.count > poolSize(pool) || !canDraw(pool, item.count)) && (
          <span className="mt-1 block text-xs font-medium text-amber-800" data-testid="random-block-problem">
            {randomBlockProblem(item.count, pool)}
          </span>
        )}
      </span>
      <PointsInput key={item.points} item={item} disabled={locked} onChange={onChange} />
      {!locked && (
        <span className="flex items-center gap-1">
          {editHref && (
            <Link href={editHref} aria-label={`Edit ${label}`} className="rounded px-2 py-0.5 text-sm font-medium text-brand-700 hover:bg-slate-100">
              Edit
            </Link>
          )}
          <button
            type="button"
            onClick={() => onMove("up")}
            disabled={first}
            aria-label={`Move ${label} up`}
            className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-500"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={() => onMove("down")}
            disabled={last}
            aria-label={`Move ${label} down`}
            className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-500"
          >
            ↓
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${label}`}
            className="rounded px-2 py-0.5 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            Remove
          </button>
        </span>
      )}
    </li>
  );
}

/** Points each; saved when the field loses focus. */
function PointsInput({ item, disabled, onChange }: { item: BuilderItem; disabled: boolean; onChange: (next: BuilderItem) => void }) {
  const [value, setValue] = useState(String(item.points));
  const commit = () => {
    const points = Number(value);
    if (pointsProblem(points) || points === item.points) {
      setValue(String(item.points));
      return;
    }
    onChange({ ...item, points });
  };
  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-600">
      <input
        type="number"
        min={0.01}
        max={100}
        step="any"
        value={value}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900 disabled:bg-slate-50"
      />
      {item.kind === "random" ? "pts each" : "pts"}
    </label>
  );
}

function SkillSelect({
  skills,
  value,
  onChange,
  name,
  label = "Skill",
}: {
  skills: { id: string; title: string }[];
  value: string;
  onChange: (id: string) => void;
  name?: string;
  label?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <select id={id} name={name} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="" disabled>
          Choose a skill
        </option>
        {skills.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title}
          </option>
        ))}
      </select>
    </div>
  );
}

type OnSkill = (skillId: string, questions: SkillQuestion[]) => void;

/** The skill chosen in a pop-up, and its questions: read each time it's chosen, since they can change in another tab. */
/** Read with fetch, not a server action: those wait in line, and a slow list would hold up saving. */
async function readSkill(courseId: string, skillId: string): Promise<{ questions?: SkillQuestion[]; error?: string }> {
  try {
    const r = await fetch(`/api/skill-questions?${new URLSearchParams({ class: courseId, skill: skillId })}`, { redirect: "manual" });
    // Signed out, every address sends you to Sign in.
    if (r.type === "opaqueredirect" || r.status === 401) return { error: SIGNED_OUT };
    if (r.status === 404) return { error: RELOAD };
    if (!r.ok) return { error: "Couldn’t load this skill’s questions. Try again." };
    return (await r.json()) as { questions: SkillQuestion[] };
  } catch {
    return { error: NOT_REACHED };
  }
}

function useSkill(courseId: string, onSkill: OnSkill) {
  const [skillId, setSkillId] = useState("");
  const [questions, setQuestions] = useState<SkillQuestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the last one asked for counts.
  const asked = useRef(0);
  const choose = async (id: string) => {
    const mine = ++asked.current;
    setSkillId(id);
    setQuestions(null);
    setError(null);
    if (!id) return;
    const result = await readSkill(courseId, id);
    if (mine !== asked.current) return;
    if (!result.questions) {
      setError(result.error ?? NOT_REACHED);
      return;
    }
    onSkill(id, result.questions);
    setQuestions(result.questions);
  };
  return { skillId, questions, error, choose };
}

/** While a skill's questions are on their way, or when they couldn't be read. */
function SkillWait({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (!error) {
    return (
      <p role="status" className="text-sm text-slate-500">
        Loading…
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <Alert>{error}</Alert>
      <button type="button" className={secondaryButtonClass} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function PickQuestions({
  courseId,
  skills,
  picked,
  onSkill,
  onAdd,
}: {
  courseId: string;
  skills: BuilderSkill[];
  picked: Set<string>;
  onSkill: OnSkill;
  onAdd: (items: BuilderItem[]) => void;
}) {
  const { skillId, questions, error, choose } = useSkill(courseId, onSkill);
  const [ticked, setTicked] = useState<string[]>([]);
  const skill = skills.find((s) => s.id === skillId);
  if (skills.length === 0) {
    return <p className="text-sm text-slate-500">This class has no skills yet.</p>;
  }
  return (
    <div className="space-y-3">
      <SkillSelect
        skills={skills}
        value={skillId}
        onChange={(id) => {
          setTicked([]);
          void choose(id);
        }}
      />
      {skill && !questions && <SkillWait error={error} onRetry={() => void choose(skillId)} />}
      {skill && questions && (
        <>
          {questions.length === 0 ? (
            <p className="text-sm text-slate-500">
              This skill has no active questions.{" "}
              <Link href={skillPath(courseId, skill.id)} className="font-medium text-brand-700 hover:underline">
                Open the skill
              </Link>
            </p>
          ) : (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto">
              {questions.map((q) => {
                const already = picked.has(q.id);
                const correct = correctLabel(q.answers, q.correct);
                return (
                  <li key={q.id}>
                    <label className={`flex gap-2 rounded-lg px-2 py-1.5 text-sm ${already ? "text-slate-400" : "hover:bg-slate-50"}`}>
                      <input
                        type="checkbox"
                        disabled={already}
                        checked={already || ticked.includes(q.id)}
                        onChange={(e) => setTicked((t) => (e.target.checked ? [...t, q.id] : t.filter((x) => x !== q.id)))}
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="line-clamp-2 text-slate-900">{plainText(q.prompt)}</span>
                        <span className="block text-xs text-slate-500">
                          {already
                            ? "On this assessment"
                            : [
                                isGraded(q.answerType) ? `${KIND_LABEL[q.answerType]}: you grade it` : `Correct in practice: ${correct.text}`,
                                q.topWrong && `most picked wrong: “${q.topWrong}”`,
                                q.held && "held for another test",
                                q.passage && `with its passage: ${q.passage}`,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <button
            type="button"
            disabled={ticked.length === 0}
            onClick={() => {
              onAdd(ticked.map((questionId) => ({ kind: "question" as const, questionId, points: 1 })));
              setTicked([]);
            }}
            className={primaryButtonClass}
          >
            {ticked.length === 0 ? "Add questions" : `Add ${questionsLabel(ticked.length)}`}
          </button>
        </>
      )}
    </div>
  );
}

function RandomBlock({
  courseId,
  skills,
  blocks,
  sizes,
  onSkill,
  onAdd,
}: {
  courseId: string;
  skills: BuilderSkill[];
  blocks: Set<string>;
  /** Each passage group's size, of these questions that could be drawn. */
  sizes: (from: PoolQuestion[]) => number[];
  onSkill: OnSkill;
  onAdd: (items: BuilderItem[]) => void;
}) {
  const id = useId();
  const choices = skills.filter((s) => !blocks.has(s.id));
  const { skillId, questions, error, choose } = useSkill(courseId, onSkill);
  const [count, setCount] = useState("3");
  const [points, setPoints] = useState("1");
  if (choices.length === 0) {
    return <p className="text-sm text-slate-500">Every skill in this class already has a random block on this assessment.</p>;
  }
  const groups = questions ? sizes(questions) : [];
  const size = poolSize(groups);
  const problem = questions ? (randomBlockProblem(Number(count), groups) ?? pointsProblem(Number(points))) : null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Each student gets different questions drawn from the skill&rsquo;s active questions (not ones already picked on this
        test).
      </p>
      <SkillSelect skills={choices} value={skillId} onChange={(id) => void choose(id)} />
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${id}-count`} className="block text-sm font-medium text-slate-700">
            How many
          </label>
          <input
            id={`${id}-count`}
            type="number"
            min={1}
            max={MAX_DRAW}
            step={1}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            className={`${inputClass} w-24`}
          />
        </div>
        <div>
          <label htmlFor={`${id}-points`} className="block text-sm font-medium text-slate-700">
            Points each
          </label>
          <input
            id={`${id}-points`}
            type="number"
            min={0.01}
            max={100}
            step="any"
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            className={`${inputClass} w-24`}
          />
        </div>
      </div>
      {skillId && !questions && <SkillWait error={error} onRetry={() => void choose(skillId)} />}
      {questions && (
        <p className="text-sm text-slate-600">
          {questionsLabel(size)} to draw from.
          {groups.some((g) => g > 1) && " A passage’s questions come together and count toward the number."}
        </p>
      )}
      {problem && <Alert>{problem}</Alert>}
      <button
        type="button"
        disabled={!questions || problem !== null}
        onClick={() => {
          onAdd([{ kind: "random", objectiveId: skillId, count: Number(count), points: Number(points) }]);
          void choose("");
        }}
        className={primaryButtonClass}
      >
        Add random block
      </button>
    </div>
  );
}
