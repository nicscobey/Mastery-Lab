"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { parsePercent } from "@/lib/late-policy";
import { checkSchoolChoices, saveSchoolChoices, undoSchoolChoices } from "@/lib/school-actions";
import { CHOICE_NAMES, choiceChanges, choiceText, classesText, count, isFixed, lateFor, lateKind, type ChoiceClass, type ClassChoice, type LateKind, type SchoolChoices } from "@/lib/schools";

const LIST: ClassChoice[] = ["late", "comparison", "after_close", "games"];
const HEAD = "hidden gap-4 border-b border-itemline bg-weekgray px-4 py-1.5 text-sm font-bold text-navy lg:grid lg:grid-cols-[minmax(0,1fr)_15rem_13.5rem]";
const ROW = "grid items-start gap-x-4 gap-y-2 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_15rem_13.5rem]";
const select = "box-input block w-full min-w-0 px-2";

/** What happens in classes when one choice becomes the same for all of them. */
const EFFECT: Record<ClassChoice, (c: SchoolChoices) => string> = {
  late: (c) => (lateKind(c.late) === "full" ? "Late work gets full credit and is marked Late in every class." : lateKind(c.late) === "none" ? "Late work gets no credit in every class, until the teacher changes a score." : `Late work loses points in every class: ${choiceText(c, "late")}.`),
  comparison: (c) => (c.comparison_on ? "Students and observers see how the class did beside each score, in every class." : "Students and observers don’t see how the class did, in any class."),
  after_close: (c) => (c.after_close_on ? "Students keep seeing the questions on tests after a class closes, in every class." : "The questions on tests are put away when a class closes, in every class."),
  games: (c) => (c.games_on ? "Students earn stars in practice, in every class." : "There are no stars in practice, in any class."),
};

/** Admin › Your school › Choices for classes. Nothing changes until Save, and a change to classes that exist asks first. */
export function SchoolChoicesForm({ saved, canUndo }: { saved: SchoolChoices; canUndo: boolean }) {
  const id = useId();
  const ready = useInBrowser();
  const [now, setNow] = useState(saved);
  const [texts, setTexts] = useState({ percent: String(saved.late?.late_percent ?? 10), lowest: String(saved.late?.lowest_percent ?? 0) });
  const [asking, setAsking] = useState<ChoiceClass[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const n = choiceChanges(saved, now);
  const set = (next: Partial<SchoolChoices>) => setNow({ ...now, ...next });
  const off = now.late !== null && lateKind(now.late) === "off";
  const percentOk = !off || parsePercent(texts.percent, { aboveMin: true }) !== null;
  const lowestOk = !off || parsePercent(texts.lowest) !== null;

  const save = () =>
    start(async () => {
      const r = await saveSchoolChoices(now);
      setAsking(null);
      if (r.error) setError(r.error);
    });
  const ask = () =>
    start(async () => {
      setError(null);
      if (!percentOk || !lowestOk) return setError("Check the numbers for late work.");
      const r = await checkSchoolChoices(now);
      if (r.error) return setError(r.error);
      if (r.classes!.length > 0) return setAsking(r.classes!);
      const s = await saveSchoolChoices(now);
      if (s.error) setError(s.error);
    });

  const answer = (label: string, value: string, options: [string, string][], pick: (v: string) => void) => (
    <select className={select} aria-label={label} value={value} disabled={!ready || busy} onChange={(e) => pick(e.target.value)}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
  const who = (choice: ClassChoice) =>
    answer(`${CHOICE_NAMES[choice]}: who can change it`, isFixed(now, choice) ? "school" : "teacher", [["teacher", "Teachers can change it"], ["school", "Same for every class"]], (v) => set({ [`${choice}_fixed`]: v === "school" }));
  const row = (name: string, says: string, first: React.ReactNode, second: React.ReactNode) => (
    <li className={ROW}>
      <div className="min-w-0">
        <p className="font-semibold text-slate-900">{name}</p>
        <p className="text-slate-700">{says}</p>
      </div>
      {first}
      {second}
    </li>
  );
  const onOff = (choice: "comparison" | "after_close" | "games", on: string, no: string) => answer(CHOICE_NAMES[choice], now[`${choice}_on`] ? "on" : "off", [["on", on], ["off", no]], (v) => set({ [`${choice}_on`]: v === "on" }));
  const head = (
    <div className={HEAD}>
      <span>Choice</span>
      <span>New classes start with</span>
      <span>Who can change it</span>
    </div>
  );
  const whole = <p className="flex min-h-9 items-center text-slate-600">For the whole school</p>;

  const reached = LIST.flatMap((c) => {
    const list = asking?.filter((a) => a.choice === c) ?? [];
    return list.length > 0 ? [{ c, list }] : [];
  });
  const teachers = new Set(asking?.map((a) => a.teacher)).size;

  return (
    <div className="space-y-4 text-sm" data-testid="school-choices">
      {canUndo && n === 0 && (
        <Message kind="good" role="status" testId="choices-saved">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p>
              <strong>Saved.</strong> You can go back to how it was before, for one day.
            </p>
            <button
              type="button"
              className="btn btn-small btn-plain"
              disabled={!ready || busy}
              aria-busy={busy}
              onClick={() =>
                start(async () => {
                  const r = await undoSchoolChoices();
                  if (r.error) setError(r.error);
                })
              }
            >
              Undo the last change
            </button>
          </div>
        </Message>
      )}
      <p className="text-slate-700">A change here is for new classes. Classes that already exist keep what they have, unless it’s the same for every class or for the whole school.</p>
      <Card title="Work and grades">
        {head}
        <ul className="divide-y divide-slate-200">
          {row(
            CHOICE_NAMES.late,
            "What happens when something is handed in after it’s due.",
            <div className="space-y-2">
              {answer(
                CHOICE_NAMES.late,
                lateKind(now.late),
                [
                  ["full", "Full credit, marked Late"],
                  ["off", "Take points off late work"],
                  ["none", "No credit until the teacher changes it"],
                ],
                (v) => {
                  const late = lateFor(v as LateKind, lateKind(now.late) === "off" ? now.late : saved.late);
                  set({ late });
                  if (v === "off" && late) setTexts({ percent: String(late.late_percent), lowest: String(late.lowest_percent) });
                },
              )}
              {off && now.late && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      inputMode="decimal"
                      aria-label="Percent off"
                      aria-invalid={!percentOk}
                      className="box-input w-16 px-2 text-right"
                      value={texts.percent}
                      disabled={busy}
                      onChange={(e) => {
                        setTexts({ ...texts, percent: e.target.value });
                        const p = parsePercent(e.target.value, { aboveMin: true });
                        // 100 would read as "no credit", which has its own choice.
                        if (p !== null && p < 100 && now.late) set({ late: { ...now.late, late_percent: p } });
                      }}
                    />
                    <span>% off each</span>
                    <select aria-label="Day or hour" className="box-input px-2" value={now.late.late_interval} disabled={busy} onChange={(e) => now.late && set({ late: { ...now.late, late_interval: e.target.value === "hour" ? "hour" : "day" } })}>
                      <option value="day">day</option>
                      <option value="hour">hour</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`${id}-lowest`}>Never below</label>
                    <input
                      id={`${id}-lowest`}
                      inputMode="decimal"
                      aria-invalid={!lowestOk}
                      className="box-input w-16 px-2 text-right"
                      value={texts.lowest}
                      disabled={busy}
                      onChange={(e) => {
                        setTexts({ ...texts, lowest: e.target.value });
                        const p = parsePercent(e.target.value);
                        if (p !== null && now.late) set({ late: { ...now.late, lowest_percent: p } });
                      }}
                    />
                    <span>%</span>
                  </div>
                  {(!percentOk || !lowestOk) && <p className="font-semibold text-red-800">Use a number from 0 to 100.</p>}
                </div>
              )}
            </div>,
            who("late"),
          )}
          {row(CHOICE_NAMES.comparison, "Students and observers see it beside each score, never with names.", onOff("comparison", "Show it", "Hide it"), who("comparison"))}
          {row(CHOICE_NAMES.after_close, "Scores and notes always stay. This is about the questions.", onOff("after_close", "Shown", "Hidden"), who("after_close"))}
        </ul>
      </Card>
      <Card title="Practice">
        {head}
        <ul className="divide-y divide-slate-200">{row(CHOICE_NAMES.games, "Students earn stars on practice questions, and periods can race.", onOff("games", "On", "Off"), who("games"))}</ul>
      </Card>
      <Card title="People">
        <ul className="divide-y divide-slate-200">
          {row(
            "Observers",
            "Parents, guardians and tutors who follow a student.",
            answer("Observers", now.observers_on ? "on" : "off", [["on", "On"], ["off", "Off"]], (v) => set({ observers_on: v === "on" })),
            whole,
          )}
          {row(
            "Who makes classes",
            "A teacher sees a class once they’ve been added to it.",
            answer("Who makes classes", now.teachers_make_classes ? "both" : "admins", [["admins", "Only admins"], ["both", "Admins and teachers"]], (v) => set({ teachers_make_classes: v === "both" })),
            whole,
          )}
        </ul>
      </Card>
      {saved.observers_on && !now.observers_on && (
        <Message kind="warn" title="Observers won’t see anything from this school">
          <p>Nobody is removed. If you turn observers on again, everything is as it was.</p>
        </Message>
      )}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
      {n > 0 && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-navy bg-white px-4 py-2.5 shadow-lg" role="status" data-testid="choices-bar">
          <strong className="flex-1 text-navy">{count(n, "change")} not saved yet</strong>
          <button
            type="button"
            className="btn btn-small btn-plain"
            disabled={busy}
            onClick={() => {
              setNow(saved);
              setTexts({ percent: String(saved.late?.late_percent ?? 10), lowest: String(saved.late?.lowest_percent ?? 0) });
              setError(null);
            }}
          >
            Cancel {count(n, "change")}
          </button>
          <button type="button" className="btn btn-small btn-main" disabled={busy} aria-busy={busy} onClick={ask}>
            {busy ? "Checking…" : "Save changes"}
          </button>
        </div>
      )}
      {asking && (
        <PopUp
          title={reached.length === 1 ? `Make ${CHOICE_NAMES[reached[0].c].toLowerCase()} the same for every class?` : "Make these the same for every class?"}
          size="question"
          onClose={() => setAsking(null)}
          testId="choices-ask"
          strip={
            <>
              <button type="button" className="btn btn-plain" onClick={() => setAsking(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-main" disabled={busy} aria-busy={busy} onClick={save}>
                {busy ? "Saving…" : "Save for every class"}
              </button>
            </>
          }
        >
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-900">
            {reached.map(({ c, list }) => (
              <li key={c}>
                {EFFECT[c](now)}{" "}
                <strong>
                  {count(list.length, "class", "classes")} {list.length === 1 ? "changes" : "change"}:
                </strong>{" "}
                {classesText(list)}.
              </li>
            ))}
            {reached.some((r) => r.c === "late") && <li>Points taken off for being late are worked out again in those classes. A score a teacher typed stays.</li>}
            <li>
              Teachers can see this choice but can’t change it. {teachers === 1 ? "The teacher is" : `Those ${teachers} teachers are`} told in News.
            </li>
          </ul>
        </PopUp>
      )}
    </div>
  );
}
