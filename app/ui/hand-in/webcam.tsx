"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { cropToPage, findPageIn, metricsOf, pageMetricsIn } from "@/lib/hand-in/image";
import { AutoShot, type Quad } from "@/lib/hand-in/page-finder";
import { liveStatus, meterValue, pageProblem, type LiveView, type SharpnessLevel } from "@/lib/hand-in/sharpness";

// The computer's camera for a hand-in (docs/hand-in-grader-calendar-design.md,
// "Computer camera (webcam), with a live sharpness meter"; the page finder:
// docs/review/hand-in-scan.md). A few times a second it looks for a sheet of
// paper, outlines it, and measures the page alone (not the room behind it)
// with the same sharpness check as every other page. With "Take it when
// steady" on, the picture is taken by itself after a second of a sharp,
// steady page: once per page, and never with no page in view. The picture
// that's kept is just the page, flattened. If the page can't be found (white
// paper on a white desk), the button still takes the whole picture. The live
// picture is shown as a mirror, so moving the page is easy; the picture that's
// kept is not, so the writing reads the right way. The
// camera stops when the panel closes, or the page is hidden or left.

/** How often it looks. */
const MEASURE_MS = 250;

export const CAMERA_DENIED =
  "The camera isn't allowed for this site. To use it, allow the camera in your browser's settings and try again. Or choose files, or use your phone.";
export const NO_CAMERA = "No camera was found on this computer. Choose files, or use your phone.";

/** The camera's stream, or the plain message for why it didn't start. */
async function openCamera(): Promise<MediaStream | string> {
  if (!navigator.mediaDevices?.getUserMedia) return NO_CAMERA;
  try {
    const opened = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
    // Keep focusing on what's held up, on cameras that can (many laptops' can't).
    const track = opened.getVideoTracks()[0];
    const can = track?.getCapabilities?.() as { focusMode?: string[] } | undefined;
    if (can?.focusMode?.includes("continuous")) {
      await track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
    }
    return opened;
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
  /** A JPEG of the page alone, or of the whole picture when no page was found. */
  onCapture: (photo: Blob, cropped: boolean) => void;
  onClose: () => void;
  /** Pages still allowed. */
  room: number;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  // No camera at all is known at once; otherwise it's starting.
  const [state, setState] = useState<State>(() => (typeof navigator.mediaDevices?.getUserMedia === "function" ? { kind: "starting" } : { kind: "error", message: NO_CAMERA }));
  const [view, setView] = useState<LiveView>("no-page");
  const [outline, setOutline] = useState<Quad | null>(null);
  const [shape, setShape] = useState("4 / 3");
  const [mirror, setMirror] = useState(true);
  const [meter, setMeter] = useState(0);
  const [auto, setAuto] = useState(true);
  const [taken, setTaken] = useState(0);
  const [flash, setFlash] = useState(false);
  const autoShot = useRef(new AutoShot());
  const saving = useRef(false);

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
    // A tablet's back camera points away from the student: a mirror would be the wrong way round.
    setMirror(opened.getVideoTracks()[0]?.getSettings?.().facingMode !== "environment");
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

  /** Takes the picture: the page alone when there is one, or the whole picture (the button only). */
  const capture = useCallback((byItself = false) => {
    const v = video.current;
    if (!v || !v.videoWidth || room <= 0 || saving.current) return;
    // Look again at this very moment: the page may have moved since the last look.
    const found = findPageIn(v, v.videoWidth, v.videoHeight);
    const quad = found.state === "page" ? found.quad : null;
    if (byItself && !quad) return;
    let c: HTMLCanvasElement;
    if (quad) {
      c = cropToPage(v, v.videoWidth, v.videoHeight, quad);
    } else {
      c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d")?.drawImage(v, 0, 0);
    }
    // The hand-in page checks every picture again: don't take one by itself that it would refuse.
    if (byItself && pageProblem(metricsOf(c, c.width, c.height, true), level) !== null) return;
    saving.current = true;
    c.toBlob(
      (b) => {
        saving.current = false;
        if (!b) return;
        autoShot.current.taken();
        setTaken((n) => n + 1);
        setFlash(true);
        setTimeout(() => setFlash(false), 250);
        onCapture(b, quad !== null);
      },
      "image/jpeg",
      0.92,
    );
  }, [onCapture, room, level]);

  // Look at the live picture a few times a second.
  useEffect(() => {
    if (state.kind !== "live") return;
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      const v = video.current;
      if (!v || !v.videoWidth) return;
      const [w, h] = [v.videoWidth, v.videoHeight];
      setShape(`${w} / ${h}`);
      const found = findPageIn(v, w, h);
      const quad = found.state === "page" ? found.quad : null;
      const m = quad ? pageMetricsIn(v, w, h, quad) : metricsOf(v, w, h);
      const problem = pageProblem(m, level);
      setMeter(quad ? meterValue(m, level) : 0);
      setOutline(found.state === "none" ? null : found.quad);
      const shoot = autoShot.current.look(performance.now(), quad, quad !== null && problem === null);
      if (found.state !== "page") setView(found.state === "far" ? "far" : "no-page");
      else if (problem !== null) setView(problem);
      else setView(auto && autoShot.current.waiting ? "taken" : "ready");
      if (auto && shoot) capture(true);
    };
    // The next look waits at least as long as this one took, so a slow computer keeps up.
    const again = () => {
      const began = performance.now();
      look();
      const cost = performance.now() - began;
      timer = setTimeout(again, Math.max(MEASURE_MS - cost, cost));
    };
    timer = setTimeout(again, MEASURE_MS);
    return () => clearTimeout(timer);
  }, [state.kind, level, auto, capture]);

  const good = view === "ready" || view === "taken";
  const noPage = view === "no-page" || view === "far";
  // With no page found the button still works: the student decides, and the hand-in page checks the picture.
  const canTake = state.kind === "live" && (good || noPage) && room > 0;
  return (
    <section aria-labelledby="webcam-heading" className="space-y-3 panel p-4" data-testid="webcam">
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
          <div className="relative mx-auto w-full max-w-xl overflow-hidden rounded-lg bg-slate-900" style={{ aspectRatio: shape }}>
            {/* The picture and the outline turn over together. Only the screen does: the picture taken comes from the camera itself. */}
            <div className="absolute inset-0" style={mirror ? { transform: "scaleX(-1)" } : undefined} data-testid="webcam-mirror">
              <video ref={video} playsInline muted className="h-full w-full object-cover" aria-label="The camera's picture" data-testid="webcam-video" />
              {/* The page that was found. */}
              {outline && (
                <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" data-testid="webcam-page">
                  <polygon
                    points={outline.map((p) => `${p.x * 100},${p.y * 100}`).join(" ")}
                    fill="none"
                    strokeWidth={4}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    className={good ? "stroke-emerald-400" : "stroke-amber-300"}
                  />
                </svg>
              )}
            </div>
            {flash && <div aria-hidden className="absolute inset-0 bg-white/70" />}
            {state.kind === "starting" && <p className="absolute inset-0 flex items-center justify-center text-sm text-white">Starting the camera…</p>}
          </div>
          {mirror && (
            <p className="text-center text-sm text-slate-600" data-testid="webcam-mirror-note">
              Writing looks backwards here, like in a mirror. It will be the right way round in your hand-in.
            </p>
          )}
          <div className="space-y-1">
            <div
              role="meter"
              aria-label="Sharpness"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(meter * 100)}
              className="h-2 w-full overflow-hidden rounded-full border border-box bg-white"
              data-testid="webcam-meter"
            >
              <div className={`h-full ${good ? "bg-emerald-500" : "bg-amber-500"}`} style={{ width: `${Math.round(meter * 100)}%` }} />
            </div>
            <p role="status" aria-live="polite" className="text-sm text-slate-800" data-testid="webcam-status" data-view={view}>
              {state.kind === "live" ? (room <= 0 ? "That's 20 pages, the most a hand-in can have." : liveStatus(view)) : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={noPage ? secondaryButtonClass : primaryButtonClass} disabled={!canTake} onClick={() => capture()} data-testid="webcam-take">
              {noPage ? "Take the whole picture anyway" : "Take picture"}
            </button>
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="size-4" data-testid="webcam-auto" />
              Take each page by itself when it&rsquo;s steady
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
