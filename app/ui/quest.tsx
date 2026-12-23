"use client";

import { SWAP_RULE, swappedText } from "@/lib/practice-page";
import { useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { SaltyFace } from "@/app/ui/salty-face";
import {
  awardText, howStarsWork, missionSteps, missionTitle, stars as starWord, startLine, startMood, statusWords, stepsText, weekText,
  type QuestSkill, type SaltyMood, type StarAward, type StarsInfo,
} from "@/lib/quest";
import { completeTutorial } from "@/lib/tutorial-actions";
import { setPracticeLook } from "@/lib/practice-actions";

// The Quest look for practice (docs/game-mode-design.md, step 2, GQ1): a
// start screen, a mission header with step dots, Salty's one-line reactions
// and a results screen. Only looks: the server still decides every answer.
// Salty is a set of pictures from the lab model, moved with CSS, so the
// practice page loads nothing heavy (no 3D).

const STATUS_TONE: Record<QuestSkill["status"], string> = {
  proficient: "text-accent-700",
  developing: "text-brand-700",
  not_started: "text-slate-600",
};

/**
 * Salty's face (app/ui/salty-face.tsx) and his one line, read out politely as
 * it changes. His mood follows the moment (lib/quest.ts: startMood,
 * reactionMood, resultsMood). "row" puts the bubble beside him (the start and
 * results screens, and under the answer on a narrow screen); "column" fills a
 * column beside the question, with the bubble under him.
 */
export function SaltySays({
  line,
  mood = "happy",
  layout = "row",
  testId = "salty-says",
}: {
  /** Null while a question is waiting for its answer: he's there, but quiet. */
  line: string | null;
  mood?: SaltyMood;
  layout?: "row" | "column";
  testId?: string;
}) {
  const column = layout === "column";
  return (
    <div className={column ? "space-y-4" : "flex items-center gap-4 sm:gap-5"} data-testid={testId} data-mood={mood}>
      <SaltyFace mood={mood} line={line} className={column ? "w-full" : "w-28 sm:w-40"} testId={`${testId}-face`} />
      <div aria-live="polite" className="min-w-0">
        {line && (
          <p
            key={line}
            className={`rounded-2xl border border-itemline bg-white px-4 py-3 text-base leading-snug text-slate-800 motion-safe:animate-[bubble-in_320ms_ease-out_80ms_both] ${column ? "rounded-t-md" : "rounded-l-md"}`}
            data-testid={`${testId}-line`}
          >
            <span className="sr-only">Salty: </span>
            {line}
          </p>
        )}
      </div>
    </div>
  );
}

/** "Mission: Reach Proficient in Molar mass", with the rule's four steps as dots, each with its word. */
export function MissionHeader({ skill, marks }: { skill: string; marks: boolean[] | null }) {
  const steps = missionSteps(marks ?? []);
  const proficient = steps[steps.length - 1].done;
  const next = steps.findIndex((s) => !s.done);
  return (
    <div data-testid="mission-header">
      <p className="text-xs font-semibold text-slate-500">Mission</p>
      <p className="text-base font-bold text-navy" data-testid="mission-title">
        {missionTitle(skill, proficient)}
      </p>
      {marks && (
        <div className="mt-3" role="img" aria-label={stepsText(steps)} data-testid="mission-steps">
          <ol className="flex items-center" aria-hidden="true">
            {steps.map((s, i) => (
              <li key={s.label} className={`flex items-center ${i < steps.length - 1 ? "flex-1" : ""}`}>
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    s.done
                      ? "bg-navy text-white"
                      : i === next
                        ? "border-[3px] border-navy bg-white text-navy"
                        : "border-2 border-box bg-white text-slate-500"
                  }`}
                  data-done={s.done}
                >
                  {s.done ? "✓" : i + 1}
                </span>
                {i < steps.length - 1 && <span className={`h-1 flex-1 ${s.done ? "bg-navy" : "bg-itemline"}`} />}
              </li>
            ))}
          </ol>
          <div className="mt-1 grid grid-cols-4 text-xs leading-tight text-slate-600" aria-hidden="true">
            {steps.map((s, i) => (
              <span key={s.label} className={`${i === 0 ? "text-left" : i === steps.length - 1 ? "text-right" : "text-center"} ${i === next ? "font-semibold text-sky-800" : ""}`}>
                {s.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** "Today's run": the skills with their status words, Salty's line, and Start run (which goes full screen). */
export function QuestStart({
  title,
  skills,
  fullScreen,
  onStart,
  pending,
  error,
  stars,
}: {
  title: string;
  skills: QuestSkill[];
  /** The teacher requires full screen. */
  fullScreen: boolean;
  onStart: () => void;
  pending: boolean;
  error: React.ReactNode;
  /** Today's stars and "How stars work" (GS1). */
  stars?: React.ReactNode;
}) {
  return (
    <section className="panel overflow-hidden" data-testid="quest-start">
      <h2 className="bar px-5 py-3 text-xl font-bold">Today&rsquo;s run: {title}</h2>
      <div className="space-y-5 p-5">
      <SaltySays line={startLine(skills)} mood={startMood(skills)} />
      {stars}
      {skills.length > 0 && (
        <div className="rounded-[10px] border border-itemline bg-white px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Your skills in this practice</h3>
          <ul className="mt-2 space-y-1.5" data-testid="quest-skills">
            {skills.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-x-4 text-sm">
                <span className="text-slate-800">{s.title}</span>
                <span className={`font-semibold ${STATUS_TONE[s.status]}`}>{statusWords(s)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-sm text-slate-600">
        {fullScreen
          ? "The run is in full screen. If you switch tabs, open another window or leave full screen while a question is showing, that question won’t count, and your teacher will be notified."
          : SWAP_RULE}
      </p>
      <p className="text-sm text-slate-600">
        Want a question bigger? Pinch on the trackpad, or use the A&minus; and A+ buttons at the top.
      </p>
      <div className="flex justify-end">
        <button type="button" onClick={onStart} disabled={pending} aria-busy={pending} className={`${primaryButtonClass} px-6 text-base`} data-tour="enter-fullscreen">
          {pending ? "Loading…" : "Start run"}
        </button>
      </div>
      {error}
      </div>
    </section>
  );
}

/** The run's results: answered, right, the skills that reached Proficient, and Salty's line. */
export function QuestResults({
  ended,
  answered,
  correct,
  voided,
  fullScreen,
  reached,
  line,
  mood,
  stars,
  children,
}: {
  ended: "done" | "idle";
  answered: number;
  correct: number;
  voided: number;
  /** The teacher requires full screen: those didn't count. If not, they were swapped. */
  fullScreen: boolean;
  reached: string[];
  line: string;
  mood: SaltyMood;
  /** Stars this run and this week (GS1). */
  stars?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="panel overflow-hidden" data-testid="quest-results">
      <h1 className="bar px-5 py-3 text-xl font-bold">{ended === "idle" ? "This run ended" : "Run complete!"}</h1>
      <div className="space-y-5 p-5">
      {ended === "idle" && <p className="text-slate-600">It ended after 30 minutes without activity.</p>}
      {reached.map((skill) => (
        <div key={skill} className="flex items-center gap-3 rounded-xl border-2 border-accent-500 bg-accent-50 px-4 py-3" data-testid="quest-reached">
          <svg viewBox="0 0 24 24" className="size-8 shrink-0 text-accent-600" fill="currentColor" aria-hidden="true">
            <path d="M12 1.8l3.1 6.4 7 1-5.1 4.9 1.2 7-6.2-3.3-6.2 3.3 1.2-7L1.9 9.2l7-1z" />
          </svg>
          <p className="font-semibold text-accent-800">{skill} is now Proficient</p>
        </div>
      ))}
      <dl className="grid grid-cols-2 gap-3" data-testid="attempt-score">
        <div className="rounded-[10px] border border-itemline bg-white px-4 py-3">
          <dt className="text-xs text-slate-600">Answered</dt>
          <dd className="text-2xl font-extrabold text-slate-900">{answered}</dd>
        </div>
        <div className="rounded-[10px] border border-itemline bg-white px-4 py-3">
          <dt className="text-xs text-slate-600">Right</dt>
          <dd className="text-2xl font-extrabold text-slate-900">{correct}</dd>
        </div>
      </dl>
      {stars}
      {voided > 0 && (
        <p className={`text-sm ${fullScreen ? "text-amber-800" : "text-slate-600"}`}>
          {fullScreen ? <>{voided} {voided === 1 ? "question" : "questions"} didn&rsquo;t count because you left the run.</> : swappedText(voided)}
        </p>
      )}
      <SaltySays line={line} mood={mood} />
      {children}
      </div>
    </section>
  );
}

/**
 * The student's own "Plain look" switch: kept with them (not the device), so
 * it's the same on any computer. Changes the page at once; says if it
 * couldn't be saved.
 */
export function PlainLookSwitch({ plain, onChange }: { plain: boolean; onChange: (plain: boolean) => void }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          role="switch"
          checked={plain}
          onChange={async (e) => {
            const next = e.target.checked;
            onChange(next);
            setState("saving");
            const r = await setPracticeLook(next);
            setState(r.ok ? "saved" : "error");
          }}
          className="size-4 accent-brand-600"
          data-testid="plain-look"
        />
        Plain look
      </label>
      <span role="status" className="text-xs" data-testid="plain-look-state">
        {state === "saving" && <span className="text-slate-500">Saving…</span>}
        {state === "saved" && <span className="text-accent-700">✓ Saved</span>}
        {state === "error" && <span className="text-red-700">Not saved: it&rsquo;s set for now. Check your connection and switch it again.</span>}
      </span>
    </span>
  );
}

function Star({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="currentColor" aria-hidden="true">
      <path d="M12 1.8l3.1 6.4 7 1-5.1 4.9 1.2 7-6.2-3.3-6.2 3.3 1.2-7L1.9 9.2l7-1z" />
    </svg>
  );
}

/** "★ 7 / 20 today": today's stars from answers against the class's daily goal. */
export function StarChip({ info }: { info: StarsInfo }) {
  const done = info.today >= info.goal;
  return (
    <span
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-bold ${done ? "bg-[#d3eedd] text-[#004a22]" : "bg-late text-lateink"}`}
      data-testid="star-chip"
    >
      <Star />
      <span className="sr-only">Stars today: </span>
      {info.today} / {info.goal} today
      {done && <span className="font-medium">· Goal reached</span>}
    </span>
  );
}

/**
 * "How stars work": open the first time a student sees stars, until they press
 * Got it; a closed disclosure after that.
 */
export function HowStars({ goal, intro }: { goal: number; intro: boolean }) {
  const [open, setOpen] = useState(intro);
  const how = howStarsWork(goal);
  return (
    <details
      className="rounded-[10px] border-[1.5px] border-amber-200 bg-white px-4 py-3 text-sm"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      data-testid="how-stars"
    >
      <summary className="cursor-pointer font-bold text-slate-900">How stars work</summary>
      <p className="mt-2 font-semibold text-slate-900" data-testid="how-stars-lead">{how.lead}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
        {how.rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {intro && (
        <button
          type="button"
          className="mt-3 btn btn-plain"
          onClick={() => {
            setOpen(false);
            void completeTutorial("stars_intro");
          }}
        >
          Got it
        </button>
      )}
    </details>
  );
}

/** "+2 stars: right answer, comeback", after an answer. */
export function StarAwardLine({ award }: { award: StarAward }) {
  const text = awardText(award);
  if (!text) return null;
  return (
    <p
      className={`inline-flex items-center gap-1.5 text-sm font-semibold ${award.earned > 0 ? "text-amber-800" : "text-slate-600"}`}
      aria-live="polite"
      data-testid="star-award"
    >
      {award.earned > 0 && <Star className="size-4 text-amber-500" />}
      {text}
    </p>
  );
}

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The results screen's stars: this run, and this week (Monday to Sunday) next to last week. Never anyone else's. */
export function StarsSummary({ info }: { info: StarsInfo }) {
  const week = info.days.slice(-7);
  const top = Math.max(1, ...week.map((d) => d.stars));
  return (
    <div className="rounded-[10px] border-[1.5px] border-amber-200 bg-white px-4 py-3" data-testid="stars-summary">
      <p className="inline-flex items-center gap-1.5 font-bold text-slate-900" data-testid="stars-run">
        <Star className="size-5 text-amber-500" />
        {starWord(info.run)} this run
      </p>
      <p className="mt-1 text-sm text-slate-700" data-testid="stars-week">
        {weekText(info.thisWeek, info.lastWeek)}
      </p>
      <ol className="mt-3 grid grid-cols-7 items-end gap-1.5" aria-label="Your stars each day this week">
        {week.map((d, i) => (
          <li key={d.day} className="flex flex-col items-center gap-1">
            <span className="sr-only">
              {DAY_NAMES[i]}: {starWord(d.stars)}
            </span>
            <span className="flex h-12 w-full items-end" aria-hidden="true">
              <span
                className={`w-full rounded-t ${d.day === info.schoolDay ? "bg-[#7a5200]" : "bg-late"}`}
                style={{ height: d.stars > 0 ? `${Math.max(8, Math.round((d.stars / top) * 100))}%` : "2px" }}
              />
            </span>
            <span className={`text-xs ${d.day === info.schoolDay ? "font-bold text-slate-900" : "text-slate-600"}`} aria-hidden="true">
              {DAY_LETTERS[i]}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
