"use client";

import { useState, useSyncExternalStore } from "react";
import { FreshOnReturn } from "@/app/ui/fresh-on-return";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { START_NEW } from "@/app/ui/labs/shell/start-new";
import { PopUp } from "@/app/ui/pop-up";
import { labRunHref, MODE_NAMES, type LabMode } from "@/lib/labs/registry";

// The lab page's start panel (docs/labs-dashboard-design.md): the mode, then
// Enter the lab, or Resume when that mode has an attempt in progress
// (attempts in progress are per mode). Teachers get Preview (never saved).

const MODE_TEXT: Record<LabMode, string> = {
  guided: "Step by step with Salty. Scored out of 100 when you hand in your results sheet.",
  free_play: "Practice, not graded. Choose your own indicator and work at your own pace.",
};

// The lab needs a laptop or desktop screen.
const WIDE = "(min-width: 1024px)";
const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

export type InProgress = Partial<Record<LabMode, { number: number; label: string }>>;

export function LabStartPanel({
  labId,
  modes,
  audience,
  inProgress = {},
  initialMode,
  assignment = null,
  me,
  phone = false,
  guidedText = MODE_TEXT.guided,
}: {
  labId: string;
  modes: LabMode[];
  audience: "student" | "teacher";
  inProgress?: InProgress;
  initialMode?: LabMode;
  /** An assigned lab (phase 7): its attempts belong to that assignment. */
  assignment?: string | null;
  /** Whose page this is. */
  me: string;
  /** It works on a small screen too. */
  phone?: boolean;
  guidedText?: string;
}) {
  const [mode, setMode] = useState<LabMode>(initialMode && modes.includes(initialMode) ? initialMode : modes[0]);
  const [askNew, setAskNew] = useState(false);
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => true) || phone;
  const current = audience === "student" ? inProgress[mode] : undefined;
  const button =
    "block w-full rounded-lg bg-brand-600 px-5 py-2.5 text-center text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";

  return (
    <div className="space-y-4">
      {audience === "student" && <FreshOnReturn />}
      {/* One mode is no choice: just what it is. */}
      {modes.length === 1 && phone ? (
        <p className="text-sm text-slate-700">{guidedText}</p>
      ) : (
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-slate-900">Choose a mode</legend>
        <div className="grid gap-2">
          {modes.map((m) => (
            <label
              key={m}
              className={`flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-500 ${
                mode === m ? "bg-brand-50 ring-brand-500" : "bg-white ring-slate-200 hover:bg-slate-50"
              }`}
            >
              <input type="radio" name="lab-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1 accent-brand-600" data-testid={`mode-${m}`} />
              <span>
                <span className="block font-semibold text-slate-900">
                  {MODE_NAMES[m]}
                  {audience === "student" && inProgress[m] && <span className="ml-2 text-xs font-medium text-accent-700">In progress</span>}
                </span>
                <span className="block text-sm text-slate-600">{m === "guided" ? guidedText : MODE_TEXT[m]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      )}

      {!wide ? (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="narrow-warning">
          This lab needs a laptop or desktop screen (at least 1024 pixels wide). Open it on a bigger screen, or make this window wider.
        </p>
      ) : audience === "teacher" ? (
        <a href={labRunHref(labId, mode, { preview: true })} className={button} data-testid="lab-preview">
          Preview the lab
        </a>
      ) : current ? (
        <div className="space-y-2 text-center">
          <a href={labRunHref(labId, mode, { assignment, me })} className={button} data-testid="lab-resume">
            Resume attempt {current.number} · {current.label}
          </a>
          <button type="button" onClick={() => setAskNew(true)} className="text-sm font-medium text-brand-700 underline-offset-2 hover:underline" data-testid="lab-start-new">
            Start a new attempt instead
          </button>
          {askNew && (
            <PopUp
              title={START_NEW.title}
              size="question"
              role="alertdialog"
              testId="start-new-confirm"
              onClose={() => setAskNew(false)}
              strip={
                <>
                  <a href={labRunHref(labId, mode, { startNew: true, assignment, me })} className={secondaryButtonClass} data-testid="start-new-yes">
                    {START_NEW.yes}
                  </a>
                  <button type="button" onClick={() => setAskNew(false)} className={primaryButtonClass}>
                    {START_NEW.keep}
                  </button>
                </>
              }
            >
              <p className="text-left">{START_NEW.text}</p>
            </PopUp>
          )}
        </div>
      ) : (
        <a href={labRunHref(labId, mode, { assignment, me })} className={button} data-testid="lab-enter">
          Enter the lab
        </a>
      )}

      <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
        <p className="font-semibold text-slate-900">Before you start</p>
        <ul className="mt-1.5 list-disc space-y-1 pl-5">
          <li>{phone ? "A laptop is best, with Chrome, Safari or Edge. A phone works too." : "Use a laptop or desktop with Chrome, Safari or Edge."}</li>
          <li>The lab opens in full screen. Press Esc to leave.</li>
          <li>{audience === "teacher" ? "A preview is never saved." : "Your progress saves as you go, and when you leave."}</li>
        </ul>
      </div>
    </div>
  );
}
