// The photo sharpness check for hand-ins (docs/hand-in-grader-calendar-design.md,
// Part 1). One module for every way a page arrives (chosen file, this
// computer's camera, a phone): the same measure and the same thresholds.
//
// Measured on a grayscale copy of the page (at most ANALYSIS_LONG_SIDE
// pixels on its long side), on the page alone when it's been found:
//   - sharpness: how quickly the pen strokes go from paper to ink, compared
//     with how dark they are. So a page full of writing and one with three
//     faint lines score alike, and only blur lowers it. It's measured in four
//     directions and the worst counts, since a shaken photo is only blurred
//     one way. 100 is the Normal bar.
//   - brightness: the mean gray level, 0 to 255.
// (Before December 2026 it was the variance of the Laplacian over the whole
// photo, which a sharp desk or a dense page could pass however blurry. The
// new number is on the same scale, so the bars and saved pages still read
// the same way.) Tuned against lib/hand-in/test/fixtures and the measurements
// in docs/review/hand-in-scan-2.md.

export type SharpnessLevel = "normal" | "relaxed" | "off";

/** The long side of the grayscale copy the check measures. */
export const ANALYSIS_LONG_SIDE = 1280;
/**
 * The brightness bars were set on whole photos, desk and all; the page alone is
 * this much brighter, so a photo's brightness is scaled back to match them.
 */
export const PHOTO_BRIGHTNESS = 0.88;
/** The part left out on each side of a page that's been cut out: its own edges say nothing about the writing. */
export const PAGE_INSET = 0.04;
/** The same when no page was found: the desk is mostly round the outside. */
export const PHOTO_INSET = 0.15;

export const THRESHOLDS: Record<Exclude<SharpnessLevel, "off">, { minSharpness: number; minBrightness: number }> = {
  normal: { minSharpness: 100, minBrightness: 80 },
  relaxed: { minSharpness: 30, minBrightness: 55 },
};

export type PageMetrics = { sharpness: number; brightness: number };
export type PageProblem = "blurry" | "dark" | null;

/** Grayscale (Rec. 601 luma) from RGBA pixels. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const gray = new Float32Array(width * height);
  for (let i = 0, j = 0; j < gray.length; i += 4, j += 1) {
    gray[j] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }
  return gray;
}

/** A stroke's steepest step as a part of its whole height, for a page at the Normal bar (1 = from paper to ink in one pixel). */
const STEP_AT_NORMAL = 0.2;
/** Fewer strokes than this in a direction say nothing. */
const MIN_STROKES = 200;

/** Sharpness and brightness (mean) of a grayscale image, leaving out `inset` of it on every side. */
export function measure(gray: Float32Array | Uint8Array, width: number, height: number, inset = PAGE_INSET): PageMetrics {
  const x0 = Math.floor(width * inset);
  const y0 = Math.floor(height * inset);
  const [x1, y1] = [width - x0, height - y0];
  let sum = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) sum += gray[y * width + x];
  const n = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const brightness = n ? sum / n : 0;
  let worst = Infinity;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const step = strokeStep(gray, width, height, dx, dy, [x0, y0, x1, y1]);
    if (step !== null) worst = Math.min(worst, step);
  }
  // Nothing that looks like writing: a blank page, or one too blurry to show any.
  if (worst === Infinity) return { sharpness: 0, brightness };
  return { sharpness: 100 * (worst / STEP_AT_NORMAL) ** 3, brightness };
}

/**
 * How far the darkest writing is from the paper, looking wide enough that even
 * very blurry writing shows. Specks of noise on a blurry page are well under it.
 */
function inkHeight(gray: Float32Array | Uint8Array, width: number, height: number, dx: number, dy: number, box: number[]): number {
  const REACH = 24;
  const o = dy * width + dx;
  const hist = new Uint32Array(256);
  let n = 0;
  for (let y = Math.max(box[1], REACH); y < Math.min(box[3], height - REACH); y += 6) for (let x = Math.max(box[0], REACH); x < Math.min(box[2], width - REACH); x += 6) {
    let lo = 255;
    let hi = 0;
    for (let k = -REACH; k <= REACH; k += 2) {
      const v = gray[y * width + x + k * o];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    hist[Math.round(hi - lo)] += 1;
    n += 1;
  }
  let skip = n * 0.02;
  let v = 255;
  while (v > 0 && (skip -= hist[v]) > 0) v -= 1;
  return v;
}

/** The middle stroke's steepest step, as a part of its height, along one direction; null with too few strokes. */
function strokeStep(gray: Float32Array | Uint8Array, width: number, height: number, dx: number, dy: number, box: number[]): number | null {
  const slant = dx !== 0 && dy !== 0;
  const reach = slant ? 4 : 6;
  const o = dy * width + dx;
  const [x0, x1] = [Math.max(box[0], reach), Math.min(box[2], width - reach)];
  const [y0, y1] = [Math.max(box[1], reach), Math.min(box[3], height - reach)];
  // Counted: strokes at least 0.4 as dark as the page's darkest this way.
  const least = Math.max(20, 0.4 * inkHeight(gray, width, height, dx, dy, box));
  const steps: number[] = [];
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
    const i = y * width + x;
    const a = Math.abs(gray[i + o] - gray[i - o]);
    if (a < 4 || a < Math.abs(gray[i + 2 * o] - gray[i]) || a < Math.abs(gray[i] - gray[i - 2 * o])) continue;
    let lo = 255;
    let hi = 0;
    for (let k = -reach; k <= reach; k += 1) {
      const v = gray[i + k * o];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (hi - lo >= least) steps.push(a / 2 / (slant ? Math.SQRT2 : 1) / (hi - lo));
  }
  if (steps.length < MIN_STROKES) return null;
  steps.sort((a, b) => a - b);
  return steps[steps.length >> 1];
}

/** What's wrong with a page at this level, or null when it's fine (always fine with the check Off). */
export function pageProblem(m: PageMetrics, level: SharpnessLevel): PageProblem {
  if (level === "off") return null;
  const t = THRESHOLDS[level];
  if (m.brightness < t.minBrightness) return "dark";
  if (m.sharpness < t.minSharpness) return "blurry";
  return null;
}

/** "Too blurry to read. Retake page 3" / "Too dark to read. Retake page 3". */
export function problemText(problem: Exclude<PageProblem, null>, pageNumber: number): string {
  return `${problem === "dark" ? "Too dark" : "Too blurry"} to read. Retake page ${pageNumber}`;
}

export const RETAKE_TIP = "Hold still, tap the page to focus, use good light.";

/** What the computer's camera sees right now. "taken": this page's picture is done, waiting for the next. */
export type LiveView = "no-page" | "far" | "dark" | "blurry" | "ready" | "taken";

/** The live camera's plain status line. */
export function liveStatus(view: LiveView): string {
  if (view === "no-page") return "Looking for a page. Hold up one sheet so all four corners show.";
  if (view === "far") return "Hold the page closer to the camera.";
  if (view === "dark") return "Too dark. Turn toward the light or move somewhere brighter.";
  if (view === "blurry") return "Too blurry. Hold the page still and closer to the light.";
  if (view === "taken") return "Got it. For another page, take this one away and hold up the next.";
  return "Page found. Hold still.";
}

/** 0 to 1 for a meter: where the sharpness sits against this level's bar (1 = at twice the bar or more). */
export function meterValue(m: PageMetrics, level: SharpnessLevel): number {
  if (level === "off") return 1;
  return Math.max(0, Math.min(1, m.sharpness / (2 * THRESHOLDS[level].minSharpness)));
}

/** The analysis copy's size for an image of width × height. */
export function analysisSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, ANALYSIS_LONG_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
