"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AddQuestionButton } from "@/app/ui/question-types";
import { questionAction } from "@/lib/question-bank-actions";
import { useSetTabStatus } from "@/app/ui/builder-shell";
import { inputClass } from "@/app/ui/form-styles";
import { ChangeTag, useHold } from "@/app/ui/open-work";
import { listChanges } from "@/lib/open-work";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useToast } from "@/app/ui/toast";
import { useFollowAfter } from "@/app/ui/use-follow";
import { newSkillPath, practicePath, skillPath } from "@/lib/paths";
import { addQuestionsLabel, questionsNeeded, readinessText, skillsStatus, type SkillReadiness } from "@/lib/practice-page";
import { savePracticeSkills } from "@/lib/practice-page-actions";

// The practice's Skills tab (docs/one-page-builder-design.md §12.1, §3.4):
// its skills in order (move up and down, remove with Undo), each with its
// question count; a skill short of 10 active questions is flagged in amber
// with "+ Add N questions". The Add skills panel beside it (under it on a
// phone) searches the class's skills, this unit's first. Every change saves on
// its own and reaches every period that has the practice (students keep
// their progress; a new skill starts at Not started). Once assigned, a skill
// can only be added when it's ready.

export type SkillChoice = SkillReadiness & { code: string | null; unitId: string | null };

const label = (s: SkillChoice) => (s.code ? `${s.code} · ${s.title}` : s.title);

export function PracticeSkills({
  courseId,
  reviewId,
  unitId,
  units,
  selected,
  skills,
  assigned,
  editable,
  added = null,
}: {
  courseId: string;
  reviewId: string;
  /** The practice's unit (its skills are listed first). */
  unitId: string | null;
  units: { id: string; title: string }[];
  selected: SkillChoice[];
  /** Every skill in the class (its own and shared in), archived ones left out. */
  skills: SkillChoice[];
  /** Periods it's assigned to: then only ready skills can be added. */
  assigned: number;
  editable: boolean;
  /** A question just written for one of these skills. */
  added?: { questionId: string; skillId: string; draft: boolean } | null;
}) {
  const id = useId();
  const toast = useToast();
  const setStatus = useSetTabStatus();
  const [query, setQuery] = useState("");
  const [unit, setUnit] = useState<string>("all");
  const byId = new Map([...skills, ...selected].map((s) => [s.id, s]));
  const entries = (list: string[]) => list.map((x) => ({ id: x, name: byId.get(x)?.title ?? "A skill" }));
  const hold = useHold<string[]>({
    key: "skills",
    op: "skills",
    parts: true,
    saved: selected.map((s) => s.id),
    send: (v) => v,
    read: (sent) => sent as string[],
    lines: (was, now) => listChanges("Skill", entries(was), entries(now)),
  });
  const [ids, setIds] = useState(hold.start);
  const chosen = ids.map((x) => byId.get(x)).filter((s) => s !== undefined);

  // The list the changes not saved yet were made on: a skill another window added since stays.
  const madeOn = useRef(ids);
  const save = useAutosave(async (next: string[]) => {
    const r = await savePracticeSkills(courseId, reviewId, next, madeOn.current);
    if (r.message) toast({ message: r.message });
    return r;
  }, { delay: 600, hold: { ...hold, put: (next) => hold.put(next, madeOn.current) } });

  const settled = save.state === "idle" || save.state === "saved";
  useFollowAfter(selected.map((s) => s.id), setIds, !settled || hold.edit !== undefined);

  const change = (next: string[]) => {
    if (settled) madeOn.current = ids;
    setIds(next);
    setStatus("skills", skillsStatus(next.map((x) => byId.get(x)).filter((s) => s !== undefined)));
    save.schedule(next);
  };
  const move = (index: number, by: number) => {
    const next = [...ids];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    change(next);
  };
  // Back from writing a question: say so once, with Undo, and take it out of the address.
  const router = useRouter();
  const [fresh, setFresh] = useState(added);
  if (added && added.questionId !== fresh?.questionId) setFresh(added);
  const freshId = added?.questionId ?? null;
  useEffect(() => {
    if (!added) return;
    const skill = byId.get(added.skillId);
    toast({
      message: added.draft ? `Draft saved in ${skill?.title ?? "the skill"}.` : `Added to ${skill?.title ?? "the skill"}.`,
      undo: async () => {
        const gone = await reach(questionAction("delete", added.questionId, added.skillId, courseId));
        // Already given to a student: it leaves practice instead.
        return gone?.error ? questionAction("archive", added.questionId, added.skillId, courseId) : gone;
      },
    });
    router.replace(`${practicePath(courseId, reviewId)}?tab=skills`, { scroll: false });
    // Once for each question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshId]);
  const remove = (skill: SkillChoice) => {
    const before = ids;
    change(ids.filter((x) => x !== skill.id));
    toast({ message: `${skill.title} removed`, undo: () => change(before) });
  };

  const q = query.trim().toLowerCase();
  const addable = skills
    .filter((s) => !ids.includes(s.id) && !s.archived)
    .filter((s) => unit === "all" || (unit === "none" ? s.unitId === null : s.unitId === unit))
    .filter((s) => !q || label(s).toLowerCase().includes(q))
    // This unit's first, then by title.
    .sort((a, b) => Number(b.unitId === unitId) - Number(a.unitId === unitId) || a.title.localeCompare(b.title));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start" data-testid="practice-skills">
      <section aria-labelledby={`${id}-in`} className="panel">
        <div className="flex flex-wrap items-center justify-between gap-2 bar px-5 py-3">
          <h2 id={`${id}-in`} className="text-xl font-bold">
            Skills in this practice
          </h2>
          <SavedCheck state={save.state} error={save.error} />
        </div>
        <p className="px-5 pt-3 text-sm text-slate-600">
          Students practice these in order.
          {assigned > 0 && " Every period gets the same skills. Students keep their progress, and a new skill starts at Not started."}
        </p>
        {chosen.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500" data-testid="no-skills">
            No skills yet. Add at least one from the list.
          </p>
        ) : (
          <ol className="mt-2 divide-y divide-slate-100" data-testid="chosen-skills">
            {chosen.map((s, index) => {
              const short = readinessText(s);
              const need = questionsNeeded(s);
              return (
                <li key={s.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 ${fresh?.skillId === s.id ? "bg-accent-50" : ""}`} data-testid="chosen-skill">
                  <span className="w-5 shrink-0 text-sm text-slate-400">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-slate-900">{label(s)}</span>
                      <ChangeTag edit={hold.edit} id={s.id} />
                    </span>
                    {short ? (
                      <span className="text-xs font-medium text-amber-700" data-testid="skill-short">
                        {short}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">{s.activeQuestions} questions</span>
                    )}
                    {fresh?.skillId === s.id && <span className="ml-2 text-xs font-semibold text-accent-800">Just added</span>}
                  </span>
                  <Link href={skillPath(courseId, s.id)} className="text-sm font-medium text-brand-700 hover:text-brand-800">
                    See questions
                  </Link>
                  {!s.archived && (
                    <AddQuestionButton courseId={courseId} skill={s} back={{ kind: "practice", id: reviewId }} label={need > 0 ? addQuestionsLabel(need) : undefined} />
                  )}
                  {editable && (
                    <span className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => move(index, -1)}
                        disabled={index === 0}
                        aria-label={`Move ${s.title} up`}
                        className="rounded px-1.5 py-0.5 text-sm text-slate-500 hover:bg-slate-100 disabled:invisible"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, 1)}
                        disabled={index === chosen.length - 1}
                        aria-label={`Move ${s.title} down`}
                        className="rounded px-1.5 py-0.5 text-sm text-slate-500 hover:bg-slate-100 disabled:invisible"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(s)}
                        aria-label={`Remove ${s.title}`}
                        className="rounded px-2 py-0.5 text-sm text-slate-500 hover:bg-slate-100"
                      >
                        Remove
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {editable && (
        <section aria-labelledby={`${id}-add`} className="panel lg:sticky lg:top-40" data-testid="add-skills">
          <div className="flex items-center justify-between gap-2 bar px-4 py-3">
            <h2 id={`${id}-add`} className="text-xl font-bold">
              Add skills
            </h2>
            <Link href={newSkillPath(courseId, unitId)} className="text-sm font-medium text-brand-700 hover:text-brand-800">
              + New skill
            </Link>
          </div>
          <div className="space-y-2 px-4 py-3">
            <label htmlFor={`${id}-q`} className="sr-only">
              Search skills
            </label>
            <input
              id={`${id}-q`}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search skills"
              className={`${inputClass} mt-0`}
              data-testid="skill-search"
            />
            <label htmlFor={`${id}-unit`} className="sr-only">
              Unit
            </label>
            <select id={`${id}-unit`} value={unit} onChange={(e) => setUnit(e.target.value)} className={`${inputClass} mt-0`}>
              <option value="all">All units</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                  {u.id === unitId ? " (this unit)" : ""}
                </option>
              ))}
              <option value="none">No unit</option>
            </select>
          </div>
          {addable.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-slate-500">
              {skills.filter((s) => !ids.includes(s.id)).length === 0 ? "Every skill in this class is in this practice." : "No skills match."}
            </p>
          ) : (
            <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
              {addable.map((s) => {
                const blocked = assigned > 0 && questionsNeeded(s) > 0;
                return (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-800">{label(s)}</span>
                      <span className={`text-xs ${questionsNeeded(s) > 0 ? "text-amber-700" : "text-slate-500"}`}>
                        {readinessText(s) ?? `${s.activeQuestions} questions`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => change([...ids, s.id])}
                      disabled={blocked}
                      title={blocked ? "It's assigned, so a skill needs 10 active questions before it's added." : undefined}
                      aria-label={`Add ${s.title}`}
                      className="shrink-0 rounded px-2 py-0.5 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:text-slate-400 disabled:hover:bg-transparent"
                      data-testid="add-skill"
                    >
                      Add
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
