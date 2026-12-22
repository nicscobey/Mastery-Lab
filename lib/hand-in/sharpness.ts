// The photo sharpness check for hand-ins (docs/hand-in-grader-calendar-design.md,
// Part 1). One module for every way a page arrives (chosen file, this
// computer's camera, a phone): the same measure and the same thresholds.
//
// Measured on a small grayscale copy of the page (ANALYSIS_LONG_SIDE pixels
// on its long side), so a big photo and a small one score alike:
//   - sharpness: the variance of the Laplacian (how strong the edges are);
//   - brightness: the mean gray level, 0 to 255.
// The thresholds were tuned against lib/hand-in/test/fixtures (photos of
// handwriting: sharp, blurry, dark); the numbers and results are in
// docs/review/photo-hand-in.md.

export type SharpnessLevel = "normal" | "relaxed" | "off";

/** The long side of the grayscale copy the check measures. */
export const ANALYSIS_LONG_SIDE = 640;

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

/** Sharpness (variance of the 4-neighbour Laplacian) and brightness (mean) of a grayscale image. */
export function measure(gray: Float32Array | Uint8Array, width: number, height: number): PageMetrics {
  let sum = 0;
  for (let i = 0; i < gray.length; i += 1) sum += gray[i];
  const brightness = gray.length ? sum / gray.length : 0;
  if (width < 3 || height < 3) return { sharpness: 0, brightness };
  let n = 0;
  let mean = 0;
  let m2 = 0;
  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const i = row + x;
      const lap = gray[i - width] + gray[i + width] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      // Welford: stable for big images.
      n += 1;
      const d = lap - mean;
      mean += d / n;
      m2 += d * (lap - mean);
    }
  }
  return { sharpness: n > 1 ? m2 / n : 0, brightness };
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
