import * as THREE from "three";
import { BURETTE_CAPACITY_ML } from "@/lib/labs/titration/constants";
import { BURETTE, ML_LENGTH } from "./geometry";

// The burette's printed scale as a texture wrapped on a cylinder just outside
// the glass: a line every 0.1 mL (longer at 0.5, longest at each mL) and a
// number at every mL, like a real Class A burette. Lines and numbers sit in
// the arc that faces the viewer: numbers just left of front-center, lines
// from front-center to the right.
//
// The scale is 56 cm long but only a few mm wide, so one texture can't hold
// it sharply. It's split into stacked segments, each its own texture, and
// each covers only the front half of the tube (DECAL_ARC). Canvas x runs
// around that arc (u, front-center at 0.5), canvas y down the tube.

/** Margins above 0 (room for the maker's marking) and below 50, in meters. */
export const DECAL_TOP_MARGIN = 0.032;
export const DECAL_BOTTOM_MARGIN = 0.006;
export const DECAL_HEIGHT = BURETTE_CAPACITY_ML * ML_LENGTH + DECAL_TOP_MARGIN + DECAL_BOTTOM_MARGIN;
export const DECAL_RADIUS = BURETTE.rOuter + 0.00012;
/** The printed arc, as a fraction of a full turn (centered on the front). */
export const DECAL_ARC = 0.5;

export type GraduationSegment = { texture: THREE.CanvasTexture; /** meters below the decal top */ top: number; height: number };

/**
 * The scale as `count` stacked textures, each `segmentHeight` px tall
 * (top first). About 20 px per mm down the tube and 24 px per mm across.
 */
export function createGraduationSegments(count: number, segmentHeight: number, anisotropy: number): GraduationSegment[] {
  const height = count * segmentHeight;
  const width = segmentHeight / 4;
  const segH = DECAL_HEIGHT / count;
  return Array.from({ length: count }, (_, i) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = segmentHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, width, segmentHeight);
    // Draw the whole scale shifted up; the canvas keeps only this segment.
    ctx.translate(0, -i * segmentHeight);
    paintScale(ctx, width, height, i * segmentHeight, segmentHeight);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    return { texture, top: i * segH, height: segH };
  });
}

/** Paints the full scale (width × height px); only rows near [from, from + span) are drawn. */
function paintScale(ctx: CanvasRenderingContext2D, width: number, height: number, from: number, span: number) {
  // Meters per pixel in each direction; text is squashed vertically so it
  // isn't stretched once wrapped (the canvas isn't square in world units).
  const arcLength = 2 * Math.PI * DECAL_RADIUS * DECAL_ARC;
  const mPerPxX = arcLength / width;
  const mPerPxY = DECAL_HEIGHT / height;
  const squash = mPerPxX / mPerPxY;

  const yFor = (mL: number) => ((DECAL_TOP_MARGIN + mL * ML_LENGTH) / DECAL_HEIGHT) * height;
  // Positions are given as a fraction of the full turn (front-center = 0.5).
  const xFor = (u: number) => ((u - 0.5) / DECAL_ARC + 0.5) * width;
  // Skip anything well outside this segment.
  const near = (y: number) => y > from - 200 && y < from + span + 200;
  const ink = "#000";
  ctx.fillStyle = ink;

  // Solid black 0.4 mm lines.
  const lineH = Math.max(3, 0.0004 / mPerPxY);
  for (let i = 0; i <= BURETTE_CAPACITY_ML * 10; i += 1) {
    const y = yFor(i / 10);
    if (!near(y)) continue;
    const major = i % 10 === 0;
    const half = i % 5 === 0;
    const left = xFor(0.5);
    const right = xFor(major ? 0.63 : half ? 0.585 : 0.555);
    ctx.fillRect(left, y - lineH / 2, right - left, lineH);
  }

  // Numbers (about 4.5 mm tall) to the left of each mL line.
  const digitHeightM = 0.0046;
  const fontPx = digitHeightM / mPerPxX / 0.72;
  ctx.font = `800 ${fontPx}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  // Digits are placed one by one by their inked width, so "21" doesn't get
  // the wide gap that tabular (equal-width) figures leave around a "1".
  const gap = fontPx * 0.06;
  const inked = (ch: string) => {
    const m = ctx.measureText(ch);
    return { left: m.actualBoundingBoxLeft, width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight };
  };
  ctx.textAlign = "left";
  for (let mL = 0; mL <= BURETTE_CAPACITY_ML; mL += 1) {
    const y = yFor(mL);
    if (!near(y)) continue;
    const chars = String(mL).split("").map((ch) => ({ ch, ...inked(ch) }));
    const total = chars.reduce((s, c) => s + c.width, 0) + gap * (chars.length - 1);
    ctx.save();
    ctx.translate(xFor(0.44), y);
    ctx.scale(1, squash);
    let x = -total;
    // A thin outline in the same black makes the strokes a little heavier.
    ctx.lineJoin = "round";
    ctx.lineWidth = fontPx * 0.035;
    ctx.strokeStyle = ink;
    for (const c of chars) {
      ctx.strokeText(c.ch, x + c.left, 0);
      ctx.fillText(c.ch, x + c.left, 0);
      x += c.width + gap;
    }
    ctx.restore();
  }
  // The maker's marking, as on real burettes (two lines, to fit the front).
  ctx.font = `600 ${fontPx * 0.34}px ui-sans-serif, system-ui, Arial, sans-serif`;
  ctx.textAlign = "center";
  for (const [text, mL] of [
    ["50 mL  Class A", -2.3],
    ["±0.05 mL  20 °C", -1.7],
  ] as const) {
    ctx.save();
    ctx.translate(xFor(0.5), yFor(mL));
    ctx.scale(1, squash);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
}
