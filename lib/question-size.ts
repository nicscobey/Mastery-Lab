// How big a practice question is drawn (docs/review/bigger-salty.md): the
// student pinches on a trackpad, holds Ctrl and scrolls a mouse wheel, or
// uses the A− and A+ buttons. 1 is the normal size.

export const SMALLEST = 0.8;
export const LARGEST = 2.4;
const STEP = 0.2;

// Finer than the whole percent on screen: a slow pinch sends moves of a tenth
// of a percent, which would each round away to nothing.
const tidy = (n: number) => Math.round(Math.min(LARGEST, Math.max(SMALLEST, n)) * 10000) / 10000;

/** The next size up or down for the buttons, always a whole step (113% goes to 120%, not 133%). */
export function stepSize(size: number, dir: 1 | -1) {
  const at = size / STEP;
  const next = dir > 0 ? Math.floor(at + 1e-6) + 1 : Math.ceil(at - 1e-6) - 1;
  return tidy(next * STEP);
}

/**
 * The size after one wheel event with Ctrl down (what browsers send for a
 * trackpad pinch). A pinch sends many small moves; a mouse wheel sends a few
 * big ones, held to about a tenth each so one click isn't a leap.
 */
export function wheelSize(size: number, deltaY: number, deltaMode = 0) {
  const px = deltaMode === 0 ? deltaY : deltaY * 16;
  return tidy(size * Math.exp(-Math.max(-10, Math.min(10, px)) * 0.01));
}

/** Safari's own pinch event: its scale is counted from where the pinch began. */
export function pinchSize(from: number, scale: number) {
  return Number.isFinite(scale) && scale > 0 ? tidy(from * scale) : from;
}

/** A stored size, or the normal one when there's none or it can't be read. */
export function parseSize(raw: string | null) {
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? tidy(n) : 1;
}

export const sizeWords = (size: number) => `${Math.round(size * 100)}%`;
