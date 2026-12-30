"use client";

import { NOT_REACHED, reach } from "@/app/ui/reach";
import Link from "next/link";
import { useCallback, useId, useRef, useState } from "react";
import { useFollow } from "@/app/ui/use-follow";
import { Card } from "@/app/ui/card";
import { DropInput, DropsWaiting, useDrops } from "@/app/ui/drop-lowest";
import { CodeLockControl } from "@/app/ui/code-lock-control";
import { GameModeSettings } from "@/app/ui/game-mode-settings";
import { GradeViewSetting } from "@/app/ui/grade-view-controls";
import { LetterSetting } from "@/app/ui/letter-setting";
import { UnitViewSetting } from "@/app/ui/unit-view-setting";
import { QuestionDefaults } from "@/app/ui/question-defaults";
import { HandInDefaults } from "@/app/ui/hand-in/hand-in-defaults";
import type { FileType, Sharpness } from "@/lib/hand-in/settings";
import { LatePolicyCard } from "@/app/ui/late-policy-card";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { OneTimeTip } from "@/app/ui/one-time-tip";
import { useInBrowser } from "@/app/ui/local-time";
import { SavedCheck, SaveStatusPill, SaveStatusProvider, useAutosave, useReportSaving, WaitingTooLong } from "@/app/ui/save-status";
import { FULL_SCREEN_CHOICES, FULL_SCREEN_HINT, type FullScreenChoice } from "@/lib/practice-page";
import { ToastProvider, useToast } from "@/app/ui/toast";
import {
  categoryProblem,
  DEFAULTS_KINDS,
  KIND_LABELS,
  KIND_SINGULAR,
  MAX_CATEGORIES,
  parseWeight,
  ATTEMPT_COUNTS_LABELS,
  ATTEMPT_WAIT_LABELS,
  attemptsChoices,
  attemptsKey,
  fromAttemptsKey,
  RESULTS_RELEASE_LABELS,
  STARTING_CATEGORIES,
  weightTotal,
  type CourseDefaults,
  type DefaultsKind,
} from "@/lib/gradebook";
import { PointsBackField } from "@/app/ui/points-back";
import { toDays, toShare, type PointsBackDays, type PointsBackShare } from "@/lib/after-score";
import { CALCULATOR_CHOICES } from "@/lib/assessment-page";
import { applyDefaultsToDrafts, applyWeights, saveCategories, saveCourseDefaults, undoWeights, type SavedCategory } from "@/lib/gradebook-actions";
import { mergeCategories, ownCategories, sameCategories, type CategoryRow, type KnownCategories, type SentCategories } from "@/lib/category-merge";
import type { GameSettings } from "@/lib/game-settings";
import type { GradebookSettings } from "@/lib/gradebook-data";
import type { LatePolicyState } from "@/lib/late-policy";
import type { CourseGradeView } from "@/lib/grade-view";
import { ComparisonSetting } from "@/app/ui/comparison-setting";
import type { CourseGrading } from "@/lib/letters-data";
import type { FixedChoices } from "@/lib/schools";
import type { UnitView } from "@/lib/unit-weeks";
import { courseImportPath, managePeriodsPath, rubricsPath } from "@/lib/paths";
import { CREDIT_LABELS, TRIES_CHOICES, triesFromValue, triesValue } from "@/lib/video-questions";
import { SPEEDS } from "@/lib/videos";

// Class settings › Gradebook & defaults (docs/one-page-builder-design.md §9).
// Everything saves as the teacher edits (new weights and drops wait to be used,
// since they rewrite grades): the pill at the top says whether it
// worked, each field shows "✓ Saved" for a moment, and a check that fails says
// what to fix next to the field.

type Sheet = { id: string; title: string };

export function ClassSettings({
  courseId,
  settings,
  dropChanges,
  weightChanges,
  sheets,
  showTip,
  latePolicy,
  game,
  unitView = "list",
  unitViewSwitch = false,
  gradeView,
  comparison,
  letters,
  photoCheck,
  fileTypes,
  answerFeedback,
  fixed,
}: {
  courseId: string;
  settings: GradebookSettings;
  /** Students' grades a waiting "drop the lowest" would change. */
  dropChanges: number;
  /** Students' grades the waiting weights would change. */
  weightChanges: number;
  sheets: Sheet[];
  showTip: boolean;
  latePolicy: LatePolicyState;
  game: GameSettings;
  /** "Students see units as" (U5). */
  unitView?: UnitView;
  /** "Let students switch views". */
  unitViewSwitch?: boolean;
  /** How the Grades page writes scores. */
  gradeView: CourseGradeView;
  /** Students see how the class did on each score. */
  comparison: boolean;
  /** Letter grades: the class's switch and the school's scale. */
  letters: CourseGrading;
  /** The class's photo check for hand-ins. */
  photoCheck: Sharpness;
  /** What new hand-ins take. */
  fileTypes: FileType[];
  /** New questions start with feedback for each answer on. */
  answerFeedback: boolean;
  /** What the school keeps the same in every class. */
  fixed: FixedChoices;
}) {
  // The saved categories, for the defaults' category menus.
  const [saved, setSaved] = useState<SavedCategory[]>(() => settings.categories.map(({ id, name, weight, weightDraft }) => ({ id, name, weight, draft: weightDraft })));
  // Until the page can save, its controls wait, and look it: a click then
  // would do nothing (docs/review/settings-early-clicks.md).
  const ready = useInBrowser();
  return (
    <ToastProvider>
      <SaveStatusProvider>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900">Gradebook &amp; defaults</h2>
            <SaveStatusPill ready={ready} />
          </div>
          <WaitingTooLong ready={ready} />
          <fieldset
            disabled={!ready}
            aria-busy={!ready}
            data-testid="settings-controls"
            className={`min-w-0 space-y-6 ${ready ? "" : "cursor-progress opacity-60"}`}
          >
            <OneTimeTip tipKey="autosave_tip" show={showTip}>
              There&rsquo;s no Save button: STEMwise saves every change as you make it. Category weights and dropping the
              lowest wait for their own button.
            </OneTimeTip>
            <Categories courseId={courseId} settings={settings} dropChanges={dropChanges} weightChanges={weightChanges} onSaved={setSaved} />
            <LetterSetting courseId={courseId} initial={letters} />
            <GradeViewSetting courseId={courseId} initial={gradeView} />
            <ComparisonSetting courseId={courseId} initial={comparison} fixed={fixed.comparison} />
            <LatePolicyCard courseId={courseId} initial={latePolicy} fixed={fixed.late} />
            <Defaults courseId={courseId} defaults={settings.defaults} drafts={settings.drafts} categories={saved} sheets={sheets} />
            <UnitViewSetting courseId={courseId} initial={unitView} initialSwitch={unitViewSwitch} />
            <GameModeSettings courseId={courseId} initial={game} fixed={fixed.games} />
            <QuestionDefaults courseId={courseId} initial={answerFeedback} />
            <HandInDefaults courseId={courseId} initial={photoCheck} initialTypes={fileTypes} />
          </fieldset>
          <Card title="More settings for this class">
            <ul className="divide-y divide-slate-100 text-sm">
              <li className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <span className="text-slate-700">Periods: add, rename, archive</span>
                <Link href={managePeriodsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                  Manage periods
                </Link>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <span className="text-slate-700">Rubrics: make, change and share them</span>
                <Link href={rubricsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                  Rubrics
                </Link>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <span className="text-slate-700">School calendar and bell times (for all your classes)</span>
                <Link href="/profile/school-calendar" className="font-medium text-brand-700 hover:text-brand-800">
                  School calendar
                </Link>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <span className="text-slate-700">Bring in units, questions and quizzes from a Canvas course</span>
                <Link href={courseImportPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                  Import a Canvas course
                </Link>
              </li>
            </ul>
          </Card>
        </div>
      </SaveStatusProvider>
    </ToastProvider>
  );
}

// Gradebook categories (§9.1) ----------------------------------------------------

/** `weight`: as typed. `used`: the one grades use; a row not saved yet starts at it. */
type Row = CategoryRow;

const knownFrom = (s: GradebookSettings): KnownCategories => ({
  weighted: s.weightedDraft ?? s.weighted,
  list: s.categories.map((c) => ({ id: c.id, name: c.name, weight: c.weightDraft ?? c.weight, used: c.weight, items: c.items })),
});

const byId = (c: KnownCategories) => [...c.list].sort((a, b) => (a.id < b.id ? -1 : 1));

const toSave = (rows: Row[]) =>
  rows.map((r) => ({ id: r.id, name: r.name.trim().replace(/\s+/g, " "), weight: parseWeight(r.weight) ?? 0, ...(r.id === null ? { start: r.used } : {}) }));

function Categories({
  courseId,
  settings,
  dropChanges,
  weightChanges,
  onSaved,
}: {
  courseId: string;
  settings: GradebookSettings;
  dropChanges: number;
  weightChanges: number;
  onSaved: (categories: SavedCategory[]) => void;
}) {
  const toast = useToast();
  const nextKey = useRef(settings.categories.length + 1);
  const [rows, setRows] = useState<Row[]>(() =>
    settings.categories.map((c, i) => ({ key: i + 1, id: c.id, name: c.name, weight: String(c.weightDraft ?? c.weight), used: c.weight, items: c.items })),
  );
  // The switch as shown, and as grades use it.
  const [weighted, setWeighted] = useState(settings.weightedDraft ?? settings.weighted);
  const [usedWeighted, setUsedWeighted] = useState(settings.weighted);
  const [changes, setChanges] = useState(weightChanges);
  const [settling, setSettling] = useState<"apply" | "undo" | null>(null);
  const [settleError, setSettleError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [focusKey, setFocusKey] = useState<number | null>(null);

  // The list as this window last knew it to be saved.
  const known = useRef(knownFrom(settings));
  // Lists sent since then without an answer: any of these may be saved.
  const unanswered = useRef<SentCategories[]>([]);
  const isNow = (w: boolean, saved: SavedCategory[]) => {
    known.current = { weighted: w, list: saved.map((c) => ({ id: c.id, name: c.name, weight: c.draft ?? c.weight, used: c.weight, items: 0 })) };
  };
  /** It changed in another window: that shows here too, under what was typed here. */
  const putIn = (sent: Row[], w: boolean, now: KnownCategories) => {
    // What this window saved itself, with the answer lost, isn't news.
    const { known: was, ids } = ownCategories(known.current, unanswered.current, now);
    const theirs = !sameCategories({ ...was, list: byId(was) }, { ...now, list: byId(now) });
    known.current = now;
    unanswered.current = [];
    const named = (list: Row[]) => list.map((r) => (r.id === null && ids.has(r.key) ? { ...r, id: ids.get(r.key)! } : r));
    const keys = Object.fromEntries(now.list.map((c) => [c.id, nextKey.current++]));
    const switched = w === was.weighted ? now.weighted : w;
    setRows((cur) => mergeCategories(was.list, named(cur), now.list, keys));
    setWeighted((cur) => (cur === w ? switched : cur));
    onSaved(now.list.map((c) => ({ id: c.id, name: c.name, weight: c.used, draft: c.weight === c.used ? null : c.weight })));
    if (theirs) toast({ message: "The categories were changed in another window. Those changes are here now too." });
    return { rows: mergeCategories(was.list, named(sent), now.list, keys), weighted: switched, theirs };
  };
  /** Sends the whole list, and remembers it if no answer comes back. */
  const send = async (sent: Row[], w: boolean, moves?: Record<string, string | null>) => {
    const list = toSave(sent);
    const result = await reach(saveCategories(courseId, w, list, known.current, moves));
    if (result.error === NOT_REACHED) unanswered.current = [...unanswered.current.slice(-9), { weighted: w, rows: list.map((c, i) => ({ key: sent[i].key, id: c.id, name: c.name, weight: c.weight })) }];
    else if (result.categories) unanswered.current = [];
    return result;
  };

  const autosave = useAutosave(async (typed: { rows: Row[]; weighted: boolean }) => {
    let { rows: sent, weighted: w } = typed;
    let result = await send(sent, w);
    for (let tries = 0; result.now && tries < 4; tries++) {
      ({ rows: sent, weighted: w } = putIn(sent, w, result.now));
      result = await send(sent, w);
    }
    if (result.error || !result.categories) return { error: result.error ?? "Couldn't save.", retry: result.retry };
    isNow(w, result.categories);
    // New rows get their ids, by position in what was sent.
    const ids = new Map(sent.map((r, i) => [r.key, result.categories![i]?.id]));
    setRows((cur) => cur.map((r) => (r.id === null && ids.get(r.key) ? { ...r, id: ids.get(r.key)! } : r)));
    // With no categories the switch is used at once: there's nothing to wait for.
    if (sent.length === 0) setUsedWeighted(w);
    setChanges(result.changes ?? 0);
    onSaved(result.categories);
  });

  // Back on this page after categories came or went elsewhere (a Canvas import): the
  // whole list saves together, so an old one would undo that.
  const fromServer = settings.categories.map((c) => c.id).sort();
  useFollow(
    fromServer,
    () => {
      known.current = knownFrom(settings);
      const start = nextKey.current;
      nextKey.current += settings.categories.length;
      setRows(settings.categories.map((c, i) => ({ key: start + i, id: c.id, name: c.name, weight: String(c.weightDraft ?? c.weight), used: c.weight, items: c.items })));
    },
    autosave.state === "saving" || autosave.state === "error" || autosave.state === "failed" || rows.some((r) => r.id === null) || fromServer.join() === rows.map((r) => r.id).sort().join(),
  );

  const drops = useDrops(courseId, settings.categories, dropChanges, rows.flatMap((r) => (r.id ? [r.id] : [])));
  const problem = categoryProblem(rows);
  const newWeight = (r: Row) => parseWeight(r.weight) !== null && parseWeight(r.weight) !== r.used;
  const waiting = rows.length > 0 && (weighted !== usedWeighted || rows.some(newWeight));
  // Leaving without using them lets them go; if the browser closes first, they're here next time.
  const letGo = useCallback(() => {
    void undoWeights(courseId).then((r) => {
      if (!r.error) known.current = { weighted: usedWeighted, list: known.current.list.map((c) => ({ ...c, weight: c.used })) };
    }, () => {});
  }, [courseId, usedWeighted]);
  useReportSaving(waiting ? "waiting" : "idle", waiting ? letGo : undefined);
  /** "Use these weights", or Cancel. Every change is saved by then, so this is only about which weights grades use. */
  const settle = async (which: "apply" | "undo") => {
    setSettling(which);
    setSettleError(null);
    const r = await (which === "apply" ? applyWeights(courseId) : undoWeights(courseId)).catch(() => ({ error: "Couldn't reach STEMwise. Check your connection, then try again." }));
    setSettling(null);
    if (r.error) return setSettleError(r.error);
    known.current =
      which === "apply"
        ? { ...known.current, list: known.current.list.map((c) => ({ ...c, used: c.weight })) }
        : { weighted: usedWeighted, list: known.current.list.map((c) => ({ ...c, weight: c.used })) };
    if (which === "apply") {
      setRows((cur) => cur.map((x) => ({ ...x, used: parseWeight(x.weight) ?? x.used })));
      setUsedWeighted(weighted);
      toast({ message: changes ? `Grades use the new weights. ${changes} ${changes === 1 ? "grade" : "grades"} changed.` : "Grades use the new weights." });
    } else {
      setRows((cur) => cur.map((x) => ({ ...x, weight: String(x.used) })));
      setWeighted(usedWeighted);
    }
    setChanges(0);
  };
  /** Save the list as it is now (typing waits for a pause). */
  const commit = (next: Row[], w = weighted, now = false) => {
    setRows(next);
    if (categoryProblem(next)) return;
    if (now) autosave.saveNow({ rows: next, weighted: w });
    else autosave.schedule({ rows: next, weighted: w });
  };
  const update = (key: number, change: Partial<Row>) => commit(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const add = () => {
    const key = nextKey.current++;
    setFocusKey(key);
    // A blank name doesn't save yet; it saves once it has one.
    commit([...rows, { key, id: null, name: "", weight: "0", used: 0, items: 0 }]);
  };
  const move = (index: number, by: -1 | 1) => {
    const next = [...rows];
    const [row] = next.splice(index, 1);
    next.splice(index + by, 0, row);
    commit(next, weighted, true);
  };
  const removeEmpty = (row: Row) => {
    const index = rows.findIndex((r) => r.key === row.key);
    const next = rows.filter((r) => r.key !== row.key);
    commit(next, weighted, true);
    if (row.id === null && !row.name.trim()) return;
    toast({
      message: `Removed “${row.name.trim() || "Untitled"}”.`,
      undo: () => {
        const key = nextKey.current++;
        setRows((cur) => {
          const back = [...cur];
          back.splice(Math.min(index, back.length), 0, { ...row, key, id: null });
          if (!categoryProblem(back)) autosave.saveNow({ rows: back, weighted });
          return back;
        });
      },
    });
  };

  const total = weightTotal(rows.map((r) => parseWeight(r.weight) ?? 0));

  return (
    <Card
      title="Gradebook categories"
      description="Groups for your grades, like the ones in your Canvas gradebook. Every item goes in one, or in Not graded."
    >
      <div className="space-y-4 px-5 py-4" data-testid="categories">
        <label className="flex items-center gap-3 text-sm text-slate-800">
          <button
            type="button"
            role="switch"
            aria-checked={weighted}
            disabled={settling !== null}
            onClick={() => {
              setWeighted(!weighted);
              commit(rows, !weighted, true);
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
              weighted ? "bg-greenline" : "bg-slate-500"
            }`}
          >
            <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${weighted ? "translate-x-5" : "translate-x-0.5"}`} />
          </button>
          <span>
            <span className="font-medium">Weight the categories</span>
            <span className="block text-slate-500">
              {weighted
                ? "Each category counts for a share of the grade. In each, it’s points earned out of points possible."
                : "The grade is points earned out of points possible; categories only group the items."}
            </span>
          </span>
        </label>

        {rows.length === 0 ? (
          <div className="empty-state px-4 py-5 text-sm" data-testid="categories-empty">
            <p className="font-medium text-slate-900">Set up your gradebook categories</p>
            <p className="mt-1">
              Until you do, the class grade is points earned out of points possible. Start from a common set and change it, or add your own.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={`${primaryButtonClass} max-w-full whitespace-normal`}
                onClick={() => {
                  const next = STARTING_CATEGORIES.map((c) => ({ key: nextKey.current++, id: null, name: c.name, weight: String(c.weight), used: c.weight, items: 0 }));
                  commit(next, weighted, true);
                }}
              >
                Use Tests 40 · Quizzes 25 · Labs 20 · Practice 15
              </button>
              <button type="button" className={secondaryButtonClass} onClick={() => add()}>
                + Add category
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* relative: the sr-only headers stay inside the scroll box. */}
            <div className="table-box">
              <table className="site-table w-full min-w-[38rem] text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="w-20 py-2">
                      <span className="sr-only">Order</span>
                    </th>
                    <th scope="col" className="py-2">Name</th>
                    {weighted && <th scope="col" className="w-28 py-2">Weight</th>}
                    <th scope="col" className="w-32 py-2">Drop the lowest</th>
                    <th scope="col" className="w-20 py-2">Items</th>
                    <th scope="col" className="w-24 py-2">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.key} data-testid="category-row">
                      <td className="py-2 pr-2 whitespace-nowrap">
                        <button
                          type="button"
                          aria-label={`Move ${r.name || "category"} up`}
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                          className="rounded px-1.5 py-1 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-500"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${r.name || "category"} down`}
                          disabled={i === rows.length - 1}
                          onClick={() => move(i, 1)}
                          className="rounded px-1.5 py-1 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-500"
                        >
                          ↓
                        </button>
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          aria-label={`Category ${i + 1} name`}
                          className={`${inputClass} mt-0`}
                          value={r.name}
                          maxLength={60}
                          autoFocus={focusKey === r.key}
                          onChange={(e) => update(r.key, { name: e.target.value })}
                          onBlur={() => !problem && autosave.saveNow()}
                        />
                      </td>
                      {weighted && (
                        <td className="py-2 pr-3">
                          <span className="flex items-center gap-1">
                            <input
                              aria-label={`${r.name || `Category ${i + 1}`} weight, percent`}
                              inputMode="decimal"
                              className={`${inputClass} mt-0 w-20 text-right`}
                              value={r.weight}
                              disabled={settling !== null}
                              onChange={(e) => update(r.key, { weight: e.target.value })}
                              onBlur={() => !problem && autosave.saveNow()}
                            />
                            <span className="text-slate-500">%</span>
                          </span>
                          {usedWeighted && newWeight(r) && (
                            <span className="mt-1 block text-xs text-slate-600" data-testid="weight-now">
                              Now {r.used}%
                            </span>
                          )}
                        </td>
                      )}
                      <td className="py-2 pr-3">
                        <DropInput drops={drops} id={r.id} name={r.name || `Category ${i + 1}`} />
                      </td>
                      <td className="py-2 pr-3 text-slate-600">{r.items}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          className="rounded px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-red-700"
                          onClick={() => (r.items > 0 && r.id ? setRemoving(r) : removeEmpty(r))}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" className={secondaryButtonClass} disabled={rows.length >= MAX_CATEGORIES} onClick={() => add()}>
                + Add category
              </button>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {weighted && (
                  <span data-testid="weight-total" className={total.ok ? "font-medium text-emerald-700" : "font-medium text-amber-800"}>
                    {total.text}
                  </span>
                )}
                {problem ? (
                  <span className="text-xs font-medium text-red-700" data-testid="categories-problem">
                    Not saved: {problem}
                  </span>
                ) : (
                  <SavedCheck state={autosave.state} error={autosave.error} />
                )}
              </div>
            </div>
            {waiting && !problem && (
              <Message kind="warn" testId="weights-waiting" className="text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1 basis-60 text-slate-900" role="status">
                    <p className="font-semibold">
                      {weighted === usedWeighted ? "Grades still use the old weights" : usedWeighted ? "Grades still use the weights" : "Grades don’t use the weights yet"}
                    </p>
                    <p>
                      {autosave.state === "saving"
                        ? "Checking grades…"
                        : `${weighted === usedWeighted ? "The new ones" : usedWeighted ? "Turning them off" : "Turning them on"} would change ${changes === 0 ? "no grades" : `${changes} ${changes === 1 ? "student’s grade" : "students’ grades"}`}.`}
                    </p>
                    {settleError && <p className="font-medium text-red-700">{settleError}</p>}
                  </div>
                  <button type="button" className={secondaryButtonClass} disabled={settling !== null || (autosave.state !== "saved" && autosave.state !== "idle")} onClick={() => void settle("undo")}>
                    {settling === "undo" ? "Canceling…" : "Cancel"}
                  </button>
                  <button
                    type="button"
                    className={primaryButtonClass}
                    disabled={settling !== null || (autosave.state !== "saved" && autosave.state !== "idle")}
                    onClick={() => void settle("apply")}
                  >
                    {settling === "apply" ? "Saving…" : weighted ? "Use these weights" : "Stop using weights"}
                  </button>
                </div>
              </Message>
            )}
            <DropsWaiting drops={drops} />
          </>
        )}
        {removing && (
          <RemoveCategory
            row={removing}
            others={rows.filter((r) => r.key !== removing.key && r.id)}
            onCancel={() => setRemoving(null)}
            onRemove={async (target) => {
              const moves = { [removing.id!]: target };
              let keep = rows.filter((r) => r.key !== removing.key);
              let result = await send(keep, weighted, moves);
              if (result.now) {
                const merged = putIn(rows, weighted, result.now);
                // Only this window's own last save, whose answer got lost: carry on.
                if (!merged.theirs) {
                  keep = merged.rows.filter((r) => r.id !== removing.id);
                  result = await send(keep, merged.weighted, merged.rows.some((r) => r.id === removing.id) ? moves : undefined);
                }
              }
              if (result.now) {
                return "The categories were just changed in another window. Look at the list, then try again.";
              }
              if (result.error || !result.categories) return result.error ?? "Couldn't remove it.";
              const moved = target ? keep.find((r) => r.id === target) : null;
              setRows(
                keep.map((r, i) => ({
                  ...r,
                  id: result.categories![i]?.id ?? r.id,
                  items: r.key === moved?.key ? r.items + removing.items : r.items,
                })),
              );
              isNow(weighted, result.categories);
              setChanges(result.changes ?? 0);
              onSaved(result.categories);
              setRemoving(null);
              toast({
                message: `Removed “${removing.name}”; ${removing.items} ${removing.items === 1 ? "item" : "items"} moved to ${moved ? moved.name : "Not graded"}.`,
              });
              return null;
            }}
          />
        )}
      </div>
    </Card>
  );
}

function RemoveCategory({
  row,
  others,
  onCancel,
  onRemove,
}: {
  row: Row;
  others: Row[];
  onCancel: () => void;
  onRemove: (target: string | null) => Promise<string | null>;
}) {
  const id = useId();
  const [target, setTarget] = useState<string>(others[0]?.id ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div
      role="group"
      aria-labelledby={`${id}-title`}
      data-testid="remove-category"
      className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm"
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
    >
      <p id={`${id}-title`} className="font-medium text-slate-900">
        Remove &ldquo;{row.name}&rdquo;? It has {row.items} {row.items === 1 ? "item" : "items"}.
      </p>
      <label className="mt-2 block text-slate-700">
        Move {row.items === 1 ? "it" : "them"} to
        <select autoFocus className={`${inputClass} w-auto`} value={target} onChange={(e) => setTarget(e.target.value)}>
          {others.map((o) => (
            <option key={o.key} value={o.id!}>
              {o.name}
            </option>
          ))}
          <option value="">Not graded</option>
        </select>
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryButtonClass}
          disabled={pending} aria-busy={pending}
          onClick={async () => {
            setPending(true);
            const problem = await onRemove(target || null);
            setPending(false);
            setError(problem);
          }}
        >
          {pending ? "Removing…" : "Move and remove"}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}

// Course defaults (§9.3) ----------------------------------------------------------

function Defaults({
  courseId,
  defaults,
  drafts,
  categories,
  sheets,
}: {
  courseId: string;
  defaults: CourseDefaults;
  drafts: Record<DefaultsKind, number>;
  categories: SavedCategory[];
  sheets: Sheet[];
}) {
  const id = useId();
  const [tab, setTab] = useState<DefaultsKind>("assessment");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <Card
      title="Course defaults"
      description="What new items in this class start with. Changing a default never changes items you've already made."
    >
      <div className="px-5 pt-3" data-testid="course-defaults">
        <div
          role="tablist"
          aria-label="Course defaults for"
          className="page-tabs small-tabs"
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
            e.preventDefault();
            const i = DEFAULTS_KINDS.indexOf(tab);
            const next =
              e.key === "Home" ? 0 : e.key === "End" ? DEFAULTS_KINDS.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + DEFAULTS_KINDS.length) % DEFAULTS_KINDS.length;
            setTab(DEFAULTS_KINDS[next]);
            tabs.current[next]?.focus();
          }}
        >
          {DEFAULTS_KINDS.map((k, i) => (
            <button
              key={k}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-${k}-tab`}
              aria-controls={`${id}-${k}-panel`}
              aria-selected={tab === k}
              tabIndex={tab === k ? 0 : -1}
              onClick={() => setTab(k)}
              className="page-tab"
            >
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
        {DEFAULTS_KINDS.map((k) => (
          <div
            key={k}
            role="tabpanel"
            id={`${id}-${k}-panel`}
            aria-labelledby={`${id}-${k}-tab`}
            hidden={tab !== k}
            className="divide-y divide-slate-100"
          >
            <CategoryField courseId={courseId} kind={k} initial={defaults[k].category_id} categories={categories} />
            {k === "assessment" && <AssessmentFields courseId={courseId} defaults={defaults.assessment} />}
            {k === "lab" && (
              <ChoiceField
                courseId={courseId}
                kind="lab"
                setting="lab_grading"
                legend="How it's graded"
                initial={defaults.lab.lab_grading}
                choices={[
                  ["score", "Score (from the lab's own scoring)"],
                  ["completion", "Completion (full credit for finishing)"],
                ]}
              />
            )}
            {k === "video" && <VideoFields courseId={courseId} defaults={defaults.video} />}
            {(k === "assessment" || k === "practice") && (
              <SheetsField courseId={courseId} kind={k} initial={defaults[k].reference_sheet_ids} sheets={sheets} />
            )}
            {(k === "assessment" || k === "practice") && (
              <ChoiceField
                courseId={courseId}
                kind={k}
                setting="calculator"
                legend="Calculator"
                initial={defaults[k].calculator ?? "off"}
                choices={CALCULATOR_CHOICES}
              />
            )}
            {k === "practice" && <FullScreenField courseId={courseId} initial={defaults.practice.full_screen === true} />}
            {k === "practice" && (
              <ChoiceField
                courseId={courseId}
                kind="practice"
                setting="after_lock"
                legend="After the grade locks"
                initial={defaults.practice.after_lock ?? "practice"}
                choices={[
                  ["practice", "Students can keep practicing (grade stays the same)"],
                  ["closed", "It closes"],
                ]}
              />
            )}
            {/* Videos have no drafts: each keeps the settings it was made with. */}
            {k !== "video" && <ApplyToDrafts courseId={courseId} kind={k} count={drafts[k] ?? 0} />}
          </div>
        ))}
      </div>
    </Card>
  );
}

/** One default's row: label on the left, the control and its saved state on the right. */
function FieldRow({ label, htmlFor, children, saved }: { label: string; htmlFor?: string; children: React.ReactNode; saved: React.ReactNode }) {
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
          {label}
        </label>
      ) : (
        <span className="text-sm font-medium text-slate-700">{label}</span>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {children}
        {saved}
      </div>
    </div>
  );
}

function useDefaultSave<T>(courseId: string, kind: DefaultsKind, setting: string) {
  return useAutosave(async (value: T) => saveCourseDefaults(courseId, kind, { [setting]: value }));
}

function CategoryField({
  courseId,
  kind,
  initial,
  categories,
}: {
  courseId: string;
  kind: DefaultsKind;
  initial: string | null;
  categories: SavedCategory[];
}) {
  const id = useId();
  const [value, setValue] = useState(initial ?? "");
  const save = useDefaultSave<string | null>(courseId, kind, "category_id");
  // A category removed above: shown as Not graded (the server moved it too).
  const shown = value && categories.some((c) => c.id === value) ? value : "";
  return (
    <FieldRow label="Gradebook category" htmlFor={id} saved={<SavedCheck state={save.state} error={save.error} />}>
      <select
        id={id}
        className={`${inputClass} mt-0 w-auto`}
        value={shown}
        onChange={(e) => {
          setValue(e.target.value);
          save.saveNow(e.target.value || null);
        }}
      >
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
        <option value="">Not graded</option>
      </select>
      {categories.length === 0 && <span className="text-xs text-slate-500">Set up categories above to pick one.</span>}
    </FieldRow>
  );
}

function AssessmentFields({ courseId, defaults }: { courseId: string; defaults: CourseDefaults["assessment"] }) {
  return (
    <>
      <TimeLimitField courseId={courseId} initial={defaults.time_limit_minutes} />
      <SwitchField courseId={courseId} kind="assessment" setting="shuffle_questions" label="Shuffle questions" initial={defaults.shuffle_questions} />
      <SwitchField courseId={courseId} kind="assessment" setting="shuffle_choices" label="Shuffle answer choices" initial={defaults.shuffle_choices} />
      <SwitchField courseId={courseId} kind="assessment" setting="lock_on_leave" label="Lock students out if they leave" initial={defaults.lock_on_leave ?? true} />
      <ChoiceField
        courseId={courseId}
        kind="assessment"
        setting="results_release"
        legend="Show scores"
        initial={defaults.results_release}
        choices={RESULTS_RELEASE_LABELS}
      />
      <CodeLockDefault courseId={courseId} initial={defaults.code_lock_after ?? null} />
      <SwitchField
        courseId={courseId}
        kind="assessment"
        setting="show_answers"
        label="Also show which answers were right"
        initial={defaults.show_answers}
      />
      <SwitchField courseId={courseId} kind="assessment" setting="practice_missed" label="Practice what you missed" initial={defaults.practice_missed ?? false} />
      <PointsBackDefault courseId={courseId} defaults={defaults} />
      <AttemptsDefault courseId={courseId} initial={defaults.attempts_allowed === undefined ? 1 : defaults.attempts_allowed} />
      <ChoiceField
        courseId={courseId}
        kind="assessment"
        setting="attempt_wait"
        legend="Wait between attempts"
        initial={defaults.attempt_wait ?? "none"}
        choices={ATTEMPT_WAIT_LABELS}
      />
      <ChoiceField
        courseId={courseId}
        kind="assessment"
        setting="attempt_counts"
        legend="With more than one attempt, the score that counts"
        initial={defaults.attempt_counts}
        choices={ATTEMPT_COUNTS_LABELS}
      />
    </>
  );
}

/** Whether that practice earns points back on new assessments. It applies on each one that has the practice on. */
function PointsBackDefault({ courseId, defaults }: { courseId: string; defaults: CourseDefaults["assessment"] }) {
  const [share, setShare] = useState(toShare(defaults.points_back));
  const [days, setDays] = useState(toDays(defaults.points_back_days));
  const saveShare = useDefaultSave<PointsBackShare>(courseId, "assessment", "points_back");
  const saveDays = useDefaultSave<PointsBackDays>(courseId, "assessment", "points_back_days");
  return (
    <PointsBackField
      inDefaults
      share={share}
      days={days}
      onShare={(v) => {
        setShare(v);
        saveShare.saveNow(v);
      }}
      onDays={(v) => {
        setDays(v);
        saveDays.saveNow(v);
      }}
      saved={
        <>
          <SavedCheck state={saveShare.state} error={saveShare.error} />
          <SavedCheck state={saveDays.state} error={saveDays.error} />
        </>
      }
    >
      <p className="text-slate-600">This applies on each quiz or test that has the practice on. You can change it on each one.</p>
    </PointsBackField>
  );
}

/** Attempts allowed for new assessments: 1 (the default), 2, 3 or Unlimited (§7). */
/** Videos: the question rules and playback new videos start with. */
function VideoFields({ courseId, defaults }: { courseId: string; defaults: CourseDefaults["video"] }) {
  const id = useId();
  const [tries, setTries] = useState(triesValue(defaults.tries_per_question));
  const saveTries = useDefaultSave<number | null>(courseId, "video", "tries_per_question");
  const [speed, setSpeed] = useState(defaults.max_speed);
  const saveSpeed = useDefaultSave<number>(courseId, "video", "max_speed");
  return (
    <>
      <FieldRow label="Tries per question" htmlFor={`${id}-tries`} saved={<SavedCheck state={saveTries.state} error={saveTries.error} />}>
        <select
          id={`${id}-tries`}
          className={`${inputClass} mt-0 w-auto`}
          value={tries}
          onChange={(e) => {
            setTries(e.target.value);
            saveTries.saveNow(triesFromValue(e.target.value));
          }}
          data-testid="default-video-tries"
        >
          {TRIES_CHOICES.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </FieldRow>
      <ChoiceField
        courseId={courseId}
        kind="video"
        setting="later_try_credit"
        legend="A right answer on a later try earns"
        initial={defaults.later_try_credit}
        choices={(["full", "half", "none"] as const).map((c) => [c, CREDIT_LABELS[c]] as ["full" | "half" | "none", string])}
      />
      <SwitchField courseId={courseId} kind="video" setting="show_answer_after" label="Show the right answer after the last try" initial={defaults.show_answer_after} />
      <SwitchField courseId={courseId} kind="video" setting="rewatch_with_answers" label="Rewatch with answers after finishing" initial={defaults.rewatch_with_answers} />
      <ChoiceField
        courseId={courseId}
        kind="video"
        setting="skip_mode"
        legend="Skipping ahead"
        initial={defaults.skip_mode}
        choices={[
          ["watched", "Only to parts they've already watched"],
          ["free", "Skip freely"],
        ]}
      />
      <FieldRow label="Fastest playback speed" htmlFor={`${id}-speed`} saved={<SavedCheck state={saveSpeed.state} error={saveSpeed.error} />}>
        <select
          id={`${id}-speed`}
          className={`${inputClass} mt-0 w-auto`}
          value={speed}
          onChange={(e) => {
            setSpeed(Number(e.target.value));
            saveSpeed.saveNow(Number(e.target.value));
          }}
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s === 1 ? "1× (normal only)" : `${s}×`}
            </option>
          ))}
        </select>
      </FieldRow>
      <SwitchField courseId={courseId} kind="video" setting="captions_on" label="Captions on to start" initial={defaults.captions_on} />
    </>
  );
}

function AttemptsDefault({ courseId, initial }: { courseId: string; initial: number | null }) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const save = useDefaultSave<number | null>(courseId, "assessment", "attempts_allowed");
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start">
      <span id={`${id}-legend`} className="text-sm font-medium text-slate-700">
        Attempts allowed
      </span>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-legend`}
        className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-800"
        data-testid="default-attempts-allowed"
      >
        {attemptsChoices(value).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-choice`}
              checked={attemptsKey(value) === k}
              onChange={() => {
                const v = fromAttemptsKey(k);
                setValue(v);
                save.saveNow(v);
              }}
              className="accent-brand-600"
            />
            {label}
          </label>
        ))}
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </div>
  );
}

/** "Lock after N wrong codes" for new assessments (off by default). */
function CodeLockDefault({ courseId, initial }: { courseId: string; initial: number | null }) {
  const [value, setValue] = useState(initial);
  const save = useDefaultSave<number | null>(courseId, "assessment", "code_lock_after");
  return (
    <FieldRow label="Lock after wrong access codes" saved={null}>
      <CodeLockControl
        label="Lock after wrong access codes"
        value={value}
        saved={<SavedCheck state={save.state} error={save.error} />}
        onChange={(v, now) => {
          setValue(v);
          if (now) save.saveNow(v);
          else save.schedule(v);
        }}
      />
    </FieldRow>
  );
}

function TimeLimitField({ courseId, initial }: { courseId: string; initial: number }) {
  const id = useId();
  const [text, setText] = useState(String(initial));
  const save = useDefaultSave<number>(courseId, "assessment", "time_limit_minutes");
  const n = Number(text);
  const valid = /^\d{1,3}$/.test(text.trim()) && n >= 1 && n <= 300;
  return (
    <FieldRow
      label="Time limit"
      htmlFor={id}
      saved={valid ? <SavedCheck state={save.state} error={save.error} /> : <span className="text-xs font-medium text-red-700">Not saved: 1 to 300 minutes.</span>}
    >
      <span className="flex items-center gap-2 text-sm text-slate-700">
        <input
          id={id}
          inputMode="numeric"
          className={`${inputClass} mt-0 w-20 text-right`}
          value={text}
          aria-invalid={!valid || undefined}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (/^\d{1,3}$/.test(e.target.value.trim()) && v >= 1 && v <= 300) save.schedule(v);
          }}
          onBlur={() => valid && save.saveNow()}
        />
        minutes
      </span>
    </FieldRow>
  );
}

function SwitchField({
  courseId,
  kind,
  setting,
  label,
  initial,
}: {
  courseId: string;
  kind: DefaultsKind;
  setting: string;
  label: string;
  initial: boolean;
}) {
  const id = useId();
  const [on, setOn] = useState(initial);
  const save = useDefaultSave<boolean>(courseId, kind, setting);
  return (
    <FieldRow label={label} htmlFor={id} saved={<SavedCheck state={save.state} error={save.error} />}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          save.saveNow(e.target.checked);
        }}
        className="size-4 accent-brand-600"
      />
      <span className="text-sm text-slate-600">{on ? "On" : "Off"}</span>
    </FieldRow>
  );
}

function ChoiceField<T extends string>({
  courseId,
  kind,
  setting,
  legend,
  initial,
  choices,
}: {
  courseId: string;
  kind: DefaultsKind;
  setting: string;
  legend: string;
  initial: T;
  choices: [T, string][];
}) {
  const id = useId();
  const [value, setValue] = useState<T>(initial);
  const save = useDefaultSave<T>(courseId, kind, setting);
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start">
      <span id={`${id}-legend`} className="text-sm font-medium text-slate-700">
        {legend}
      </span>
      <div role="radiogroup" aria-labelledby={`${id}-legend`} className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-800">
        {choices.map(([v, label]) => (
          <label key={v} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-choice`}
              checked={value === v}
              onChange={() => {
                setValue(v);
                save.saveNow(v);
              }}
              className="accent-brand-600"
            />
            {label}
          </label>
        ))}
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </div>
  );
}

/** Whether new practice needs full screen (docs/practice-integrity-design.md, rule 8). */
function FullScreenField({ courseId, initial }: { courseId: string; initial: boolean }) {
  const id = useId();
  const [value, setValue] = useState<FullScreenChoice>(initial ? "required" : "not_required");
  const save = useDefaultSave<boolean>(courseId, "practice", "full_screen");
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start" data-testid="full-screen-default">
      <span id={`${id}-legend`} className="text-sm font-medium text-slate-700">
        Full screen
      </span>
      <div>
        <div role="radiogroup" aria-labelledby={`${id}-legend`} className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-800">
          {FULL_SCREEN_CHOICES.map(([v, label]) => (
            <label key={v} className="flex items-center gap-2">
              <input
                type="radio"
                name={`${id}-choice`}
                checked={value === v}
                onChange={() => {
                  setValue(v);
                  save.saveNow(v === "required");
                }}
                className="accent-brand-600"
              />
              {label}
            </label>
          ))}
          <SavedCheck state={save.state} error={save.error} />
        </div>
        <p className="mt-1.5 text-xs text-slate-500">{FULL_SCREEN_HINT[value]}</p>
      </div>
    </div>
  );
}

function SheetsField({ courseId, kind, initial, sheets }: { courseId: string; kind: DefaultsKind; initial: string[]; sheets: Sheet[] }) {
  const id = useId();
  const [chosen, setChosen] = useState<string[]>(initial);
  const save = useDefaultSave<string[]>(courseId, kind, "reference_sheet_ids");
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start">
      <span id={`${id}-legend`} className="text-sm font-medium text-slate-700">
        Reference sheets
      </span>
      <div role="group" aria-labelledby={`${id}-legend`} className="flex flex-wrap items-center gap-2 text-sm">
        {sheets.map((s) => {
          const on = chosen.includes(s.id);
          return (
            <label
              key={s.id}
              className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 ${on ? "border-brand-500 bg-brand-50 text-brand-900" : "border-slate-300 text-slate-700"}`}
            >
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => {
                  // Keep the registry's order.
                  const next = sheets.map((x) => x.id).filter((x) => (x === s.id ? e.target.checked : chosen.includes(x)));
                  setChosen(next);
                  save.saveNow(next);
                }}
                className="accent-brand-600"
              />
              {s.title}
            </label>
          );
        })}
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </div>
  );
}

function ApplyToDrafts({ courseId, kind, count }: { courseId: string; kind: DefaultsKind; count: number }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (count === 0) return null;
  const [one, many] = KIND_SINGULAR[kind];
  const noun = count === 1 ? one : many;
  return (
    <div className="flex flex-wrap items-center gap-3 py-4 text-sm text-slate-600" data-testid="apply-to-drafts">
      <span>
        {count} {noun} {count === 1 ? "isn't" : "aren't"} assigned yet and {count === 1 ? "keeps" : "keep"} the settings {count === 1 ? "it was" : "they were"} made with.
      </span>
      {asking ? (
        <>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={pending} aria-busy={pending}
            onClick={async () => {
              setPending(true);
              const result = await reach(applyDefaultsToDrafts(courseId, kind));
              setPending(false);
              if (result.error) return setError(result.error);
              setAsking(false);
              setError(null);
              toast({ message: result.message ?? "Applied." });
            }}
          >
            {pending ? "Applying…" : `Apply to ${count} ${noun}`}
          </button>
          <button type="button" className={secondaryButtonClass} onClick={() => setAsking(false)}>
            Cancel
          </button>
        </>
      ) : (
        <button type="button" className={secondaryButtonClass} onClick={() => setAsking(true)}>
          Apply these defaults to {count === 1 ? "it" : "them"} too…
        </button>
      )}
      {error && <span className="w-full text-xs font-medium text-red-700">{error}</span>}
    </div>
  );
}
