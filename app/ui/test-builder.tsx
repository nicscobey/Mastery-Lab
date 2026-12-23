"use client";

import { askConfirm } from "@/app/ui/confirm";
import { pictureIds, plainText } from "@/lib/question-pictures";
import Link from "next/link";
import { useActionState, useCallback, useId, useRef, useState, useTransition } from "react";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";
import { NumberAnswerFields } from "@/app/ui/number-answer-fields";
import { BlankFields } from "@/app/ui/blank-fields";
import { blankFromWord, type BlankSpec } from "@/lib/blanks-answer";
import { BLANKS_PARTS, CHOICES_PARTS, PartialPoints } from "@/app/ui/partial-points";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { ChangeTag, useHold, useOpenWork } from "@/app/ui/open-work";
import { QuestionRichField } from "@/app/ui/question-rich-field";
import { usePictureUploads } from "@/app/ui/use-picture-uploads";
import { correctLabel } from "@/lib/class-units";
import { listChanges, type ListEntry } from "@/lib/open-work";
import { skillPath } from "@/lib/paths";
import { saveTestItems, writeTestQuestion, type TestFormState } from "@/lib/test-actions";
import {
  groupBySkill,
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
import type { BuilderQuestion, BuilderSkill } from "@/lib/tests";
import { canDraw, drawGroups, poolSize } from "@/lib/passage-draw";
import { CHOICE_LETTERS, LONG_CHOICE_LIST, MAX_CHOICES } from "@/lib/choice-letters";
import { NO_FORM } from "@/lib/choices-answer";

// The test builder (docs/redesign-phase-8-plan.md, 8a): settings on top, the
// test's questions grouped by skill on the left, and Add questions on the
// right (pick from the class's skills, a random block, or write one here).
// Every change to the questions saves the whole list in one RPC.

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
}: {
  courseId: string;
  /** The teacher's own folder for new pictures ("Write new"). */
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
}) {
  const questionFor = new Map<string, BuilderQuestion>();
  for (const q of questions) questionFor.set(q.id, q);
  for (const s of skills) for (const q of s.questions) if (!questionFor.has(q.id)) questionFor.set(q.id, q);
  const skillTitle = new Map(skills.map((s) => [s.id, s.title]));
  skillTitle.set(ownSkillId, OWN);
  // Once students can open it, the list waits for Save changes. `written`: a question made just now, not on this page's list yet.
  const written = useRef<{ id: string; prompt: string } | null>(null);
  const work = useOpenWork();
  const hold = useHold<BuilderItem[]>({
    key: "items",
    op: "items",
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
  if (savedItems !== base) {
    setBase(savedItems);
    if (!hold.edit) setItems(savedItems);
  }
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = (next: BuilderItem[]) => {
    setItems(next);
    setError(null);
    if (hold.put(next)) return;
    startTransition(async () => {
      const result = await saveTestItems(courseId, testId, next);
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
  const pool = (skillId: string): number[] =>
    drawGroups(skills.find((s) => s.id === skillId)?.questions.filter((q) => !q.held && !picked.has(q.id)) ?? [], (q) => q.passageId ?? null).map(
      (g) => g.length,
    );
  const groups = groupBySkill(items, (questionId) => questionFor.get(questionId)?.objectiveId ?? "");

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" aria-busy={pending}>
      <section aria-labelledby="test-questions" className="min-w-0 panel">
        <div className="flex flex-wrap items-baseline justify-between gap-2 bar px-5 py-4">
          <h2 id="test-questions" className="text-xl font-bold">
            Questions
          </h2>
          <span className="text-sm text-slate-600" data-testid="test-totals">
            {questionsLabel(questionCount(items))} · {pointsLabel(totalPoints(items))}
            <span role="status" className="ml-2 text-slate-500">
              {pending ? "Saving…" : ""}
            </span>
          </span>
        </div>
        {error && (
          <div className="px-5 pt-4">
            <Alert>{error}</Alert>
          </div>
        )}
        {items.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No questions yet. Add some with Add questions.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {groups.map((group) => (
              <div key={group.skillId || "unknown"} className="px-5 py-4">
                <h3 className="text-sm font-semibold text-slate-700">{skillTitle.get(group.skillId) ?? "Another skill"}</h3>
                <ol className="mt-2 space-y-2">
                  {group.entries.map(({ item, index }) => (
                    <ItemRow
                      key={item.kind === "question" ? item.questionId : `random:${item.objectiveId}`}
                      item={item}
                      question={item.kind === "question" ? questionFor.get(item.questionId) : undefined}
                      skillTitle={skillTitle.get(item.kind === "random" ? item.objectiveId : "") ?? ""}
                      pool={item.kind === "random" ? pool(item.objectiveId) : []}
                      held={item.kind === "question" && held.has(item.questionId)}
                      locked={locked}
                      first={index === 0}
                      last={index === items.length - 1}
                      onMove={(direction) => save(moveItem(items, index, direction))}
                      onRemove={() => save(items.filter((_, i) => i !== index))}
                      onChange={(next) => save(items.map((x, i) => (i === index ? next : x)))}
                      tag={<ChangeTag edit={hold.edit} id={item.kind === "question" ? item.questionId : `random:${item.objectiveId}`} />}
                    />
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </section>

      {locked ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-4 text-sm text-slate-600">
          The questions are locked: students have started this assessment, and each student&rsquo;s paper is fixed when they
          start.
        </p>
      ) : (
        <AddQuestions
          courseId={courseId}
          teacherId={teacherId}
          testId={testId}
          skills={skills}
          units={units}
          picked={picked}
          blocks={blocks}
          pool={pool}
          onAdd={(added) => save([...items, ...added])}
          onWritten={
            work?.holding
              ? (question) => {
                  written.current = question;
                  save([...items, { kind: "question", questionId: question.id, points: question.points }]);
                }
              : null
          }
        />
      )}
    </div>
  );
}

function ItemRow({
  item,
  question,
  skillTitle,
  pool,
  held,
  locked,
  first,
  last,
  onMove,
  onRemove,
  onChange,
  tag,
}: {
  item: BuilderItem;
  question?: BuilderQuestion;
  skillTitle: string;
  /** For a random block: the skill's questions it can draw from, as each passage group's size. */
  pool: number[];
  held: boolean;
  locked: boolean;
  first: boolean;
  last: boolean;
  onMove: (direction: "up" | "down") => void;
  onRemove: () => void;
  onChange: (next: BuilderItem) => void;
  /** "New" or "Changed", while its change waits. */
  tag: React.ReactNode;
}) {
  const label =
    item.kind === "random" ? `${item.count} random from ${skillTitle}` : (question?.prompt ?? "A question");
  return (
    <li className="flex flex-wrap items-start gap-3 rounded-lg border border-slate-100 px-3 py-2 text-sm" data-testid="test-item">
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-slate-900">{label}</span>
        {tag}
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
      <PointsInput item={item} disabled={locked} onChange={onChange} />
      {!locked && (
        <span className="flex items-center gap-1">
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

/** On an open assessment: puts a question just written with the changes that wait (null: it goes on by itself). */
type OnWritten = ((question: { id: string; prompt: string; points: number }) => void) | null;

type AddTab = "pick" | "random" | "write";

function AddQuestions({
  courseId,
  teacherId,
  testId,
  skills,
  units,
  picked,
  blocks,
  pool,
  onAdd,
  onWritten,
}: {
  courseId: string;
  teacherId: string;
  testId: string;
  skills: BuilderSkill[];
  units: Units;
  picked: Set<string>;
  blocks: Set<string>;
  pool: (skillId: string) => number[];
  onAdd: (items: BuilderItem[]) => void;
  onWritten: OnWritten;
}) {
  const [tab, setTab] = useState<AddTab>("pick");
  return (
    <section aria-labelledby="add-questions" className="panel">
      <div className="bar px-5 pt-4">
        <h2 id="add-questions" className="text-xl font-bold">
          Add questions
        </h2>
        <div role="tablist" aria-label="Add questions" className="page-tabs small-tabs -mb-px mt-3">
          {(
            [
              ["pick", "Pick"],
              ["random", "Random"],
              ["write", "Write new"],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className="page-tab"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="px-5 py-4">
        {tab === "pick" && <PickQuestions courseId={courseId} skills={skills} picked={picked} onAdd={onAdd} />}
        {tab === "random" && <RandomBlock skills={skills} blocks={blocks} pool={pool} onAdd={onAdd} />}
        {tab === "write" && <WriteQuestion courseId={courseId} teacherId={teacherId} testId={testId} skills={skills} units={units} onWritten={onWritten} />}
      </div>
    </section>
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

function PickQuestions({
  courseId,
  skills,
  picked,
  onAdd,
}: {
  courseId: string;
  skills: BuilderSkill[];
  picked: Set<string>;
  onAdd: (items: BuilderItem[]) => void;
}) {
  const [skillId, setSkillId] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const skill = skills.find((s) => s.id === skillId);
  if (skills.length === 0) {
    return <p className="text-sm text-slate-500">This class has no skills yet. Write questions with Write new.</p>;
  }
  return (
    <div className="space-y-3">
      <SkillSelect
        skills={skills}
        value={skillId}
        onChange={(id) => {
          setSkillId(id);
          setTicked([]);
        }}
      />
      {skill && (
        <>
          {skill.questions.length === 0 ? (
            <p className="text-sm text-slate-500">
              This skill has no active questions.{" "}
              <Link href={skillPath(courseId, skill.id)} className="font-medium text-brand-700 hover:underline">
                Open the skill
              </Link>
            </p>
          ) : (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto">
              {skill.questions.map((q) => {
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
                                `Correct in practice: ${correct.text}`,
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
  skills,
  blocks,
  pool,
  onAdd,
}: {
  skills: BuilderSkill[];
  blocks: Set<string>;
  pool: (skillId: string) => number[];
  onAdd: (items: BuilderItem[]) => void;
}) {
  const id = useId();
  const choices = skills.filter((s) => !blocks.has(s.id));
  const [skillId, setSkillId] = useState("");
  const [count, setCount] = useState("3");
  const [points, setPoints] = useState("1");
  if (choices.length === 0) {
    return <p className="text-sm text-slate-500">Every skill in this class already has a random block on this assessment.</p>;
  }
  const groups = skillId ? pool(skillId) : [];
  const size = poolSize(groups);
  const problem = skillId ? (randomBlockProblem(Number(count), groups) ?? pointsProblem(Number(points))) : null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Each student gets different questions drawn from the skill&rsquo;s active questions (not ones already picked on this
        test).
      </p>
      <SkillSelect skills={choices} value={skillId} onChange={setSkillId} />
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
      {skillId && (
        <p className="text-sm text-slate-600">
          {questionsLabel(size)} to draw from.
          {groups.some((g) => g > 1) && " A passage’s questions come together and count toward the number."}
        </p>
      )}
      {problem && <Alert>{problem}</Alert>}
      <button
        type="button"
        disabled={!skillId || problem !== null}
        onClick={() => {
          onAdd([{ kind: "random", objectiveId: skillId, count: Number(count), points: Number(points) }]);
          setSkillId("");
        }}
        className={primaryButtonClass}
      >
        Add random block
      </button>
    </div>
  );
}

const letters = CHOICE_LETTERS;

function WriteQuestion({
  courseId,
  teacherId,
  testId,
  skills,
  units,
  onWritten,
}: {
  courseId: string;
  teacherId: string;
  testId: string;
  skills: BuilderSkill[];
  units: Units;
  onWritten: OnWritten;
}) {
  // A new form after each save.
  const [generation, setGeneration] = useState(0);
  return <WriteFields key={generation} courseId={courseId} teacherId={teacherId} testId={testId} skills={skills} units={units} onWritten={onWritten} onSaved={() => setGeneration((g) => g + 1)} />;
}

function WriteFields({
  courseId,
  teacherId,
  testId,
  skills,
  units,
  onWritten,
  onSaved,
}: {
  courseId: string;
  teacherId: string;
  testId: string;
  skills: BuilderSkill[];
  units: Units;
  onWritten: OnWritten;
  onSaved: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(async (previous: TestFormState, formData: FormData) => {
    const result = await writeTestQuestion(courseId, testId, onWritten !== null, previous, formData);
    if (result?.question) onWritten?.(result.question);
    if (result?.saved) onSaved();
    return result;
  }, undefined);
  const nextKey = useRef(MAX_CHOICES);
  const [choices, setChoices] = useState(() => [0, 1, 2, 3].map((key) => ({ key, body: "" })));
  const [correct, setCorrect] = useState<number | null>(null);
  const [saveTo, setSaveTo] = useState<"test" | "existing" | "new">("test");
  const [answerType, setAnswerType] = useState<"choice" | "choices" | "number" | "blanks">("choice");
  // Fill in the blanks (K3): the blanks in the question, in order, and each one's answer.
  const [prompt, setPrompt] = useState({ plain: "", html: "" });
  const [blankKeys, setBlankKeys] = useState<string[]>([]);
  const [blankSpecs, setBlankSpecs] = useState<Record<string, BlankSpec>>({});
  const onBlankKeys = useCallback((keys: string[]) => setBlankKeys((old) => (old.join() === keys.join() ? old : keys)), []);
  // All that apply: the right choices, by key.
  const [rightKeys, setRightKeys] = useState<number[]>([]);
  const multi = answerType === "choices";
  // Pictures in the question and the explanation (as in the bank's editor);
  // the form posts those in use, and waits while one is uploading.
  const pictures = usePictureUploads([], teacherId);
  const [explanation, setExplanation] = useState("");
  const inUse = [...pictureIds(prompt.plain), ...pictureIds(explanation)];
  const uploading = pictures.busy(inUse);
  const pictureFailed = pictures.failed(inUse);

  async function chooseType(next: "choice" | "choices" | "number" | "blanks") {
    if (next === answerType) return;
    const filled = choices.filter((c) => c.body.trim()).length;
    if (next === "blanks" && filled > 0 && answerType !== "number" && !(await askConfirm({ message: `Switch to fill in the blanks? Saving removes the ${filled} ${filled === 1 ? "choice" : "choices"}.`, action: "Switch" }))) return;
    if (next === "number" && answerType !== "blanks" && filled > 0 && !(await askConfirm({ message: `Switch to a number answer? Saving removes the ${filled} ${filled === 1 ? "choice" : "choices"}.`, action: "Switch" }))) return;
    // One answer <-> All that apply keeps what is marked right.
    if (next === "choices" && answerType === "choice" && correct !== null && rightKeys.length === 0 && choices[correct]) setRightKeys([choices[correct].key]);
    if (next === "choice" && answerType === "choices") {
      const first = choices.findIndex((c) => rightKeys.includes(c.key));
      setCorrect(first < 0 ? null : first);
    }
    setAnswerType(next);
  }

  return (
    <form action={action} className="space-y-4" data-testid="write-question">
      {inUse.length > 0 && <input type="hidden" name="pictures" value={JSON.stringify(pictures.saved(inUse))} />}
      <input type="hidden" name="correct" value={correct === null ? "" : correct + 1} />
      <input type="hidden" name="answerType" value={answerType} />
      <input type="hidden" name="correctSet" value={choices.flatMap((c, i) => (rightKeys.includes(c.key) ? [i + 1] : [])).join(",")} />
      <QuestionRichField
        name="prompt"
        label="Question"
        initialText=""
        where="question"
        testId="write-prompt"
        onChange={(plain, html) => setPrompt({ plain, html })}
        pictures={pictures}
        blanks={{ onKeys: onBlankKeys, onWord: (key, word) => setBlankSpecs((all) => ({ ...all, [key]: blankFromWord(word) })), canAdd: answerType === "blanks", count: blankKeys.length }}
      />
      <div role="radiogroup" aria-label="Answer type" className="segments max-w-full flex-wrap" data-testid="answer-type">
        {(["choice", "choices", "number", "blanks"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={answerType === t}
            onClick={() => chooseType(t)}
            className="segment"
            data-testid={`answer-type-${t}`}
          >
            {t === "choice" ? "One answer" : t === "choices" ? "All that apply" : t === "number" ? "Number" : "Fill in the blanks"}
          </button>
        ))}
      </div>
      {answerType === "blanks" ? (
        <>
        <BlankFields
          keys={blankKeys}
          specs={blankSpecs}
          onSpec={(key, spec) => setBlankSpecs((all) => ({ ...all, [key]: spec }))}
          promptHtml={prompt.html}
          promptText={prompt.plain}
        />
        <PartialPoints initial {...BLANKS_PARTS} />
        </>
      ) : answerType === "number" ? (
        <NumberAnswerFields initial={null} />
      ) : (
      <fieldset>
        <legend className="block text-sm font-medium text-slate-700">
          {multi ? "Answer choices (tick every right one; students see \u201cSelect all that apply.\u201d)" : "Answer choices (mark the correct one)"}
        </legend>
        <ol className="mt-1 space-y-2">
          {choices.map((c, i) => (
            <li key={c.key} className="flex items-center gap-2">
              {multi ? (
                <input
                  type="checkbox"
                  // Out of the form's reset (see NO_FORM): "correctSet" posts the ticks.
                  form={NO_FORM}
                  checked={rightKeys.includes(c.key)}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setRightKeys((all) => (on ? [...all, c.key] : all.filter((k) => k !== c.key)));
                  }}
                  aria-label={`Choice ${letters[i]} is right`}
                  data-testid={`write-right-${letters[i]}`}
                />
              ) : (
              <input
                type="radio"
                name={`${id}-correct`}
                form={NO_FORM}
                checked={correct === i}
                onChange={() => setCorrect(i)}
                aria-label={`Choice ${letters[i]} is correct`}
              />
              )}
              <span className="w-4 text-sm font-semibold text-slate-500">{letters[i]}</span>
              <input type="hidden" name="choice_html" value={c.body} />
              <div className="min-w-0 flex-1">
                <FullEditor
                  label={`Choice ${letters[i]}`}
                  hideLabel
                  level="short"
                  singleLine
                  compact
                  maxLength={5000}
                  value=""
                  onChange={(html) => setChoices((all) => all.map((x) => (x.key === c.key ? { ...x, body: html } : x)))}
                  testId={`write-choice-${letters[i]}`}
                />
              </div>
              {choices.length > 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setChoices((all) => all.filter((x) => x.key !== c.key));
                    setRightKeys((all) => all.filter((k) => k !== c.key));
                    setCorrect((k) => (k === null || k === i ? null : k > i ? k - 1 : k));
                  }}
                  aria-label={`Remove choice ${letters[i]}`}
                  className="rounded px-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ol>
        {choices.length < MAX_CHOICES && (
          <button
            type="button"
            onClick={() => setChoices((all) => [...all, { key: nextKey.current++, body: "" }])}
            className="mt-2 text-sm font-medium text-brand-700 hover:underline"
          >
            + Add a choice
          </button>
        )}
        {multi && (
          <div className="mt-3">
            <PartialPoints initial {...CHOICES_PARTS} />
          </div>
        )}
        {choices.length > LONG_CHOICE_LIST && (
          <p className="mt-2 text-xs text-slate-500" data-testid="long-choice-list">
            Long lists are harder to read; most questions use 4 or 5.
          </p>
        )}
      </fieldset>
      )}
      <QuestionRichField
        name="explanation"
        label="Explanation (optional, shown with answers)"
        initialText=""
        where="explanation"
        testId="write-explanation"
        onChange={(plain) => setExplanation(plain)}
        pictures={pictures}
      />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Points
          <input
            name="points"
            type="number"
            min={0.01}
            max={100}
            step="any"
            defaultValue={1}
            className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="shuffle" value="off" />
          Keep the choices in this order
        </label>
      </div>
      <fieldset>
        <legend className="block text-sm font-medium text-slate-700">Save to a skill?</legend>
        <div className="mt-1 space-y-1.5 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            <input type="radio" name="saveTo" value="test" checked={saveTo === "test"} onChange={() => setSaveTo("test")} />
            {OWN}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="saveTo"
              value="existing"
              checked={saveTo === "existing"}
              onChange={() => setSaveTo("existing")}
              disabled={skills.length === 0}
            />
            Add to an existing skill
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="saveTo" value="new" checked={saveTo === "new"} onChange={() => setSaveTo("new")} />
            Add to a new skill
          </label>
        </div>
        {saveTo === "existing" && <ExistingSkill skills={skills} />}
        {saveTo === "new" && (
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-skill-name`} className="block text-sm font-medium text-slate-700">
                Skill name
              </label>
              <input id={`${id}-skill-name`} name="skillName" required maxLength={200} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${id}-skill-unit`} className="block text-sm font-medium text-slate-700">
                Unit
              </label>
              <select id={`${id}-skill-unit`} name="skillUnit" defaultValue="" className={inputClass}>
                <option value="">No unit</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        {saveTo !== "test" && (
          <p className="mt-2 text-xs text-slate-500">
            It stays out of practice until this assessment has closed in every period (you can release it sooner from the
            skill&rsquo;s page).
          </p>
        )}
      </fieldset>
      {state?.error && <Alert>{state.error}</Alert>}
      {(uploading || pictureFailed) && (
        <p className="text-sm text-slate-600" data-testid="picture-save-state" aria-live="polite">
          {uploading ? "Not saved yet: a picture is still uploading…" : "Not saved yet: a picture didn't upload. Retry it or remove it."}
        </p>
      )}
      <button type="submit" disabled={pending || uploading || pictureFailed} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Save and add to test"}
      </button>
    </form>
  );
}

function ExistingSkill({ skills }: { skills: BuilderSkill[] }) {
  const [skillId, setSkillId] = useState("");
  return (
    <div className="mt-2">
      <SkillSelect skills={skills} value={skillId} onChange={setSkillId} name="skillId" />
    </div>
  );
}
