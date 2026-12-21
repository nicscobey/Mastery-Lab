"use client";

import { useState } from "react";
import { preload } from "react-dom";
import { primaryButtonClass } from "@/app/ui/form-styles";
import {
  awardText, howStarsWork, missionSteps, missionTitle, stars as starWord, startLine, startMood, statusWords, stepsText, weekText, SALTY_MOODS,
  type QuestSkill, type SaltyMood, type StarAward, type StarsInfo,
} from "@/lib/quest";
import { completeTutorial } from "@/lib/tutorial-actions";
import { setPracticeLook } from "@/lib/practice-actions";

// The Quest look for practice (docs/game-mode-design.md, step 2, GQ1): a
// start screen, a mission header with step dots, Salty's one-line reactions
// and a results screen. Only looks: the server still decides every answer.
// Salty is a set of small still pictures from the lab model (about 3 KB each), so
// the practice page loads nothing heavy (no 3D).

const STATUS_TONE: Record<QuestSkill["status"], string> = {
  proficient: "text-accent-700",
  developing: "text-brand-700",
  not_started: "text-slate-600",
};

/**
 * Salty's portrait and his one line. Read out politely as it changes.
 * His face follows the moment (lib/quest.ts: startMood, reactionMood,
 * resultsMood): a still from his lab model, without the lab's goggles. Each
 * new line pops him in and slides the bubble in, motion allowing.
 */
export function SaltySays({
  line,
  mood = "happy",
  size = 56,
  testId = "salty-says",
}: {
  line: string;
  mood?: SaltyMood;
  size?: number;
  testId?: string;
}) {
  // Every face is about 3 KB: fetch them all now, so a new mood shows at once.
  SALTY_MOODS.forEach((m) => preload(`/practice/salty-${m}.webp`, { as: "image" }));
  return (
    <div className="flex items-start gap-3" data-testid={testId} data-mood={mood}>
      {/* A plain img: the pictures are already small (192 px), and next/image
          would add about 6 KB of script (gzipped) to the practice page. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={`${mood}:${line}`}
        src={`/practice/salty-${mood}.webp`}
        alt=""
        width={size}
        height={size}
        decoding="async"
        className="shrink-0 rounded-full bg-slate-200 ring-2 ring-white shadow-sm motion-safe:animate-[salty-in_420ms_ease-out]"
        style={{ width: size, height: size }}
        data-testid={`${testId}-face`}
      />
      <p
        key={line}
        className="min-w-0 rounded-2xl rounded-tl-sm border border-sky-200 bg-white px-4 py-2.5 text-sm leading-snug text-slate-800 shadow-xs motion-safe:animate-[bubble-in_320ms_ease-out_80ms_both]"
        aria-live="polite"
        data-testid={`${testId}-line`}
      >
        <span className="sr-only">Salty: </span>
        {line}
      </p>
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
      <p className="text-base font-bold text-slate-900" data-testid="mission-title">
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
                      ? "bg-sky-700 text-white"
                      : i === next
                        ? "border-[3px] border-sky-700 bg-white text-sky-700"
                        : "border-2 border-slate-300 bg-white text-slate-500"
                  }`}
                  data-done={s.done}
                >
                  {s.done ? "✓" : i + 1}
                </span>
                {i < steps.length - 1 && <span className={`h-1 flex-1 ${s.done ? "bg-sky-700" : "bg-slate-200"}`} />}
              </li>
            ))}
          </ol>
          <div className="mt-1 grid grid-cols-4 text-[11px] leading-tight text-slate-600" aria-hidden="true">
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
  onStart,
  pending,
  error,
  stars,
}: {
  title: string;
  skills: QuestSkill[];
  onStart: () => void;
  pending: boolean;
  error: React.ReactNode;
  /** Today's stars and "How stars work" (GS1). */
  stars?: React.ReactNode;
}) {
  return (
    <section className="space-y-5 rounded-xl border border-sky-200 bg-sky-50 p-6 shadow-xs" data-testid="quest-start">
      <h2 className="text-2xl font-extrabold text-slate-900">Today&rsquo;s run: {title}</h2>
      <SaltySays line={startLine(skills)} mood={startMood(skills)} />
      {stars}
      {skills.length > 0 && (
        <div className="rounded-xl border border-slate-300 bg-white px-4 py-3">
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
        The run is in full screen. If you switch tabs, open another window or leave full screen while a question is
        showing, that question won&rsquo;t count, and your teacher will be notified.
      </p>
      <div className="flex justify-end">
        <button type="button" onClick={onStart} disabled={pending} className={`${primaryButtonClass} px-6 text-base`} data-tour="enter-fullscreen">
          {pending ? "Loading…" : "Start run"}
        </button>
      </div>
      {error}
    </section>
  );
}

/** The run's results: answered, right, the skills that reached Proficient, and Salty's line. */
export function QuestResults({
  ended,
  answered,
  correct,
  voided,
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
  reached: string[];
  line: string;
  mood: SaltyMood;
  /** Stars this run and this week (GS1). */
  stars?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-5 rounded-xl border border-sky-200 bg-sky-50 p-6 shadow-xs" data-testid="quest-results">
      <h1 className="text-2xl font-extrabold text-slate-900">{ended === "idle" ? "This run ended" : "Run complete!"}</h1>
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
        <div className="rounded-xl border border-slate-300 bg-white px-4 py-3">
          <dt className="text-xs text-slate-600">Answered</dt>
          <dd className="text-2xl font-extrabold text-slate-900">{answered}</dd>
        </div>
        <div className="rounded-xl border border-slate-300 bg-white px-4 py-3">
          <dt className="text-xs text-slate-600">Right</dt>
          <dd className="text-2xl font-extrabold text-slate-900">{correct}</dd>
        </div>
      </dl>
      {stars}
      {voided > 0 && (
        <p className="text-sm text-amber-800">
          {voided} {voided === 1 ? "question" : "questions"} didn&rsquo;t count because you left the run.
        </p>
      )}
      <SaltySays line={line} mood={mood} />
      {children}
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold ${
        done ? "border-accent-300 bg-accent-50 text-accent-800" : "border-amber-200 bg-amber-50 text-amber-900"
      }`}
      data-testid="star-chip"
    >
      <Star className="size-4 text-amber-500" />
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
      className="rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm"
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
          className="mt-3 min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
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
    <div className="rounded-xl border border-amber-200 bg-white px-4 py-3" data-testid="stars-summary">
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
                className={`w-full rounded-t ${d.day === info.schoolDay ? "bg-amber-500" : "bg-amber-300"}`}
                style={{ height: d.stars > 0 ? `${Math.max(8, Math.round((d.stars / top) * 100))}%` : "2px" }}
              />
            </span>
            <span className={`text-[11px] ${d.day === info.schoolDay ? "font-bold text-slate-900" : "text-slate-600"}`} aria-hidden="true">
              {DAY_LETTERS[i]}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
