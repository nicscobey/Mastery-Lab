"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { metricsOf } from "@/lib/hand-in/image";
import { liveStatus, meterValue, pageProblem, type PageProblem, type SharpnessLevel } from "@/lib/hand-in/sharpness";

// The computer's camera for a hand-in (docs/hand-in-grader-calendar-design.md,
// "Computer camera (webcam), with a live sharpness meter"): a live picture
// with the page's outline, the same sharpness check as every other page,
// measured a few times a second, and a plain status line. "Take picture"
// works only while the page is sharp, and with "Take it when steady" on, the
// picture is taken by itself after a second of sharp, steady view. The
// camera stops when the panel closes, or the page is hidden or left.

/** How often the meter measures, and how long it must stay sharp to take the picture by itself. */
const MEASURE_MS = 250;
const STEADY_MS = 1000;

export const CAMERA_DENIED =
  "The camera isn't allowed for this site. To use it, allow the camera in your browser's settings and try again. Or choose files, or use your phone.";
export const NO_CAMERA = "No camera was found on this computer. Choose files, or use your phone.";

/** The camera's stream, or the plain message for why it didn't start. */
async function openCamera(): Promise<MediaStream | string> {
  if (!navigator.mediaDevices?.getUserMedia) return NO_CAMERA;
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") return CAMERA_DENIED;
    if (name === "NotFoundError" || name === "OverconstrainedError") return NO_CAMERA;
    return "The camera didn't start. Close other apps that use it, then try again. Or choose files, or use your phone.";
  }
}

type State = { kind: "starting" } | { kind: "live" } | { kind: "error"; message: string };

export function Webcam({
  level,
  onCapture,
  onClose,
  room,
}: {
  level: SharpnessLevel;
  /** A JPEG of the frame, at the camera's full size. */
  onCapture: (photo: Blob) => void;
  onClose: () => void;
  /** Pages still allowed. */
  room: number;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  // No camera at all is known at once; otherwise it's starting.
  const [state, setState] = useState<State>(() => (typeof navigator.mediaDevices?.getUserMedia === "function" ? { kind: "starting" } : { kind: "error", message: NO_CAMERA }));
  const [problem, setProblem] = useState<PageProblem>("blurry");
  const [meter, setMeter] = useState(0);
  const [auto, setAuto] = useState(true);
  const [taken, setTaken] = useState(0);
  const [flash, setFlash] = useState(false);
  const sharpSince = useRef<number | null>(null);
  const lastShot = useRef(0);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  /** Shows the camera's stream, or says why there is none. */
  const show = useCallback(async (opened: MediaStream | string) => {
    if (typeof opened === "string") {
      setState({ kind: "error", message: opened });
      return;
    }
    stream.current = opened;
    if (video.current) {
      video.current.srcObject = opened;
      await video.current.play().catch(() => {});
    }
    setState({ kind: "live" });
  }, []);

  const start = useCallback(() => openCamera().then(show), [show]);

  // Start on open; stop on close, and whenever the page is hidden.
  useEffect(() => {
    let open = true;
    void openCamera().then((opened) => {
      if (open) return show(opened);
      if (typeof opened !== "string") opened.getTracks().forEach((t) => t.stop());
    });
    const hidden = () => {
      if (document.visibilityState === "hidden") {
        stop();
        setState({ kind: "error", message: "The camera stopped while the page was hidden." });
      }
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", stop);
      open = false;
      stop();
    };
  }, [show, stop]);

  const capture = useCallback(() => {
    const v = video.current;
    if (!v || !v.videoWidth || room <= 0) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    c.toBlob(
      (b) => {
        if (!b) return;
        lastShot.current = performance.now();
        sharpSince.current = null;
        setTaken((n) => n + 1);
        setFlash(true);
        setTimeout(() => setFlash(false), 250);
        onCapture(b);
      },
      "image/jpeg",
      0.92,
    );
  }, [onCapture, room]);

  // The meter: measure the live picture a few times a second.
  useEffect(() => {
    if (state.kind !== "live") return;
    const timer = setInterval(() => {
      const v = video.current;
      if (!v || !v.videoWidth) return;
      const m = metricsOf(v, v.videoWidth, v.videoHeight);
      const p = pageProblem(m, level);
      setProblem(p);
      setMeter(meterValue(m, level));
      const now = performance.now();
      if (p !== null) {
        sharpSince.current = null;
        return;
      }
      sharpSince.current ??= now;
      // A second sharp and steady, and a moment since the last picture (to turn the page).
      if (auto && now - sharpSince.current >= STEADY_MS && now - lastShot.current >= 3000) capture();
    }, MEASURE_MS);
    return () => clearInterval(timer);
  }, [state.kind, level, auto, capture]);

  const canTake = state.kind === "live" && problem === null && room > 0;
  return (
    <section aria-labelledby="webcam-heading" className="space-y-3 rounded-xl border border-slate-300 bg-white p-4" data-testid="webcam">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="webcam-heading" className="text-sm font-semibold text-slate-900">
          This computer&rsquo;s camera
        </h3>
        <button type="button" className={secondaryButtonClass} onClick={onClose} data-testid="webcam-close">
          Done with the camera
        </button>
      </div>
      {state.kind === "error" ? (
        <div className="space-y-2">
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="webcam-error">
            {state.message}
          </p>
          <button type="button" className={secondaryButtonClass} onClick={() => {
              setState(typeof navigator.mediaDevices?.getUserMedia === "function" ? { kind: "starting" } : { kind: "error", message: NO_CAMERA });
              void start();
            }}
          >
            Try the camera again
          </button>
        </div>
      ) : (
        <>
          <div className="relative mx-auto aspect-[4/3] w-full max-w-xl overflow-hidden rounded-lg bg-slate-900">
            <video ref={video} playsInline muted className="h-full w-full object-cover" aria-label="The camera's picture" data-testid="webcam-video" />
            {/* The page's outline: hold the paper inside it. */}
            <div aria-hidden className={`pointer-events-none absolute inset-y-[6%] left-1/2 aspect-[8.5/11] -translate-x-1/2 rounded-md border-4 ${canTake ? "border-emerald-400" : "border-white/70"}`} />
            {flash && <div aria-hidden className="absolute inset-0 bg-white/70" />}
            {state.kind === "starting" && <p className="absolute inset-0 flex items-center justify-center text-sm text-white">Starting the camera…</p>}
          </div>
          <div className="space-y-1">
            <div
              role="meter"
              aria-label="Sharpness"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(meter * 100)}
              className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
              data-testid="webcam-meter"
            >
              <div className={`h-full ${problem === null ? "bg-emerald-500" : "bg-amber-500"}`} style={{ width: `${Math.round(meter * 100)}%` }} />
            </div>
            <p role="status" aria-live="polite" className="text-sm text-slate-800" data-testid="webcam-status" data-problem={problem ?? ""}>
              {state.kind === "live" ? (room <= 0 ? "That's 20 pages, the most a hand-in can have." : liveStatus(problem)) : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={primaryButtonClass} disabled={!canTake} onClick={capture} data-testid="webcam-take">
              Take picture
            </button>
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="size-4" data-testid="webcam-auto" />
              Take it by itself when it&rsquo;s steady
            </label>
            {taken > 0 && (
              <span className="text-sm text-slate-600" data-testid="webcam-taken">
                {taken} {taken === 1 ? "picture" : "pictures"} taken
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
