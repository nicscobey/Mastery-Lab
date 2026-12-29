"use client";

import { useProgress } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { LabDialog } from "./lab-dialog";
import { SALTY_ITEM } from "./salty/load";
import type { Quality } from "./stage/quality";
import { START_NEW } from "./start-new";

// The lab takes a few seconds to open: the room's lighting, textures and the
// gloves download, then Salty is built and the shaders compile. Until it's all
// done, a card over the lab says what's happening, with a progress bar; then
// it says the lab is ready, and the student starts when they are.
//
// Ready means: nothing is downloading, everything that started has finished,
// and the lab has since drawn a run of frames without compiling a shader (so
// the first-frame compiles and Salty's build are behind us).

/**
 * Frames to draw, with nothing loading and no new shader compiled, before the
 * lab counts as ready. (A plain count of 24 was over a second and a half's
 * wait on a slow computer, after everything was done.)
 */
const SETTLE_FRAMES = 8;
/** If nothing ever reports loading (all cached), ready after this long anyway. */
const FALLBACK_SECONDS = 8;

/** Inside the canvas: calls onReady once the lab has loaded and settled. */
/** The slowest a lab may be at its best (seconds a frame) before it's too much for this computer: 40 frames a second, as in stage.tsx. */
const TOO_SLOW = 1 / 40;
/** Frames in a row, with no shader compiled, that are enough to tell. */
const TELLING_FRAMES = 6;

/**
 * Reports once the lab has loaded and drawn steadily for a few frames. On the
 * way there, `onSlow` is asked once for each graphics level, if even the
 * quickest of a few steady frames was too slow: on Auto, the graphics step
 * down before the student sees the lab.
 */
export function ReadyProbe({ quality, onSlow, onReady }: { quality: Quality; onSlow: () => void; onReady: () => void }) {
  const calm = useRef(0);
  const elapsed = useRef(0);
  const programs = useRef(0);
  const steady = useRef(0);
  const best = useRef(Infinity);
  const asked = useRef<Quality | null>(null);
  const done = useRef(false);
  useFrame(({ gl }, dt) => {
    if (done.current) return;
    elapsed.current += dt;
    const { active, loaded, total } = useProgress.getState();
    const settled = !active && (total > 0 ? loaded >= total : elapsed.current > FALLBACK_SECONDS);
    const compiled = gl.info.programs?.length ?? 0;
    const same = compiled > 0 && compiled === programs.current;
    programs.current = compiled;
    calm.current = settled && same ? calm.current + 1 : 0;
    steady.current = same ? steady.current + 1 : 0;
    best.current = same ? Math.min(best.current, dt) : Infinity;
    if (steady.current >= TELLING_FRAMES && best.current > TOO_SLOW && quality !== "low" && asked.current !== quality) {
      asked.current = quality;
      onSlow();
      return;
    }
    if (calm.current >= SETTLE_FRAMES) {
      done.current = true;
      onReady();
    }
  });
  return null;
}

function stepFor(item: string, pct: number, guided: boolean) {
  if (pct >= 100) return guided ? "Almost ready: Salty is putting his goggles on…" : "Almost ready: setting out the glassware…";
  if (item === SALTY_ITEM) return "Salty is getting ready…";
  if (/\/lighting\//.test(item)) return "Turning on the lights…";
  if (/\.(glb|gltf)$/i.test(item)) return "Finding your gloves…";
  return "Setting up the lab bench…";
}

export function LabLoading({
  ready,
  guided,
  onStart,
  resumed = false,
  onStartNew,
}: {
  ready: boolean;
  guided: boolean;
  onStart: () => void;
  /** A saved attempt in progress came back: offer to start again instead. */
  resumed?: boolean;
  onStartNew?: () => void;
}) {
  const { loaded, total, item } = useProgress();
  // Downloads are most of the wait; the last stretch is building and compiling.
  const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
  const shown = ready ? 100 : Math.min(92, Math.max(6, pct * 0.92));
  const start = useRef<HTMLButtonElement>(null);
  // A new attempt ends the one in progress for good: asked first.
  const [askNew, setAskNew] = useState(false);
  useEffect(() => {
    if (ready) start.current?.focus();
  }, [ready]);

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm" data-testid="lab-loading">
      <div
        className="w-[26rem] max-w-[calc(100vw-2rem)] rounded-2xl bg-white p-6 text-center shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lab-loading-title"
        aria-busy={!ready}
      >
        {ready ? (
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-xl text-emerald-700" aria-hidden>
            ✓
          </span>
        ) : (
          <span className="mx-auto block h-11 w-11 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" aria-hidden />
        )}
        <h2 id="lab-loading-title" className="mt-4 text-lg font-semibold text-slate-900">
          {ready ? "Your lab is ready" : "Loading your lab"}
        </h2>
        <p className="mt-1 text-sm text-slate-600" role="status" aria-live="polite" data-testid="lab-loading-status">
          {ready
            ? resumed
              ? "Welcome back: you'll carry on where you left off."
              : guided
                ? "Salty is waiting for you at the bench."
                : "Everything is set out on the bench."
            : "Setting up the lab takes a few seconds."}
        </p>

        <div
          className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-label="Loading progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(shown)}
        >
          <div className={`h-full rounded-full transition-[width] duration-500 ${ready ? "bg-emerald-500" : "bg-brand-600"}`} style={{ width: `${shown}%` }} />
        </div>
        <p className="mt-2 h-4 text-xs text-slate-500">{ready ? "" : stepFor(item, pct, guided)}</p>

        <button
          ref={start}
          type="button"
          onClick={onStart}
          disabled={!ready}
          className="mt-5 w-full rounded-lg bg-brand-600 px-5 py-2.5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          data-testid="lab-start"
        >
          {ready ? (resumed ? "Carry on" : "Start the lab") : "Loading…"}
        </button>
        {ready && resumed && onStartNew && (
          <button type="button" onClick={() => setAskNew(true)} className="mt-3 text-sm font-medium text-brand-700 underline-offset-2 hover:underline" data-testid="lab-start-new">
            Start a new attempt instead
          </button>
        )}
      </div>
      {askNew && (
        <LabDialog title={START_NEW.title} onClose={() => setAskNew(false)} closeLabel={START_NEW.keep} testId="start-new-confirm">
          <p className="text-sm text-slate-700">{START_NEW.text}</p>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => {
                setAskNew(false);
                onStartNew?.();
              }}
              className={secondaryButtonClass}
              data-testid="start-new-yes"
            >
              {START_NEW.yes}
            </button>
          </div>
        </LabDialog>
      )}
    </div>
  );
}
