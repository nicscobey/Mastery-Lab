import * as THREE from "three";
import { JERSEY, VNECK, type JerseyLayout } from "./body";

// Salty's Pacifica basketball jersey, painted on a canvas that wraps the
// fitted shell (body.ts: u goes round by arc length, back center at 0 and
// front center at 0.5; v goes up). White mesh fabric, "PACIFICA" arched
// across the chest, "00" in blue with a green outline (front and back), and
// blue-and-green trim at the V-neck and armholes. The V and the armholes are
// cut out (transparent): fur and arms show through.

export const JERSEY_BLUE = "#1d5bb8";
export const JERSEY_GREEN = "#2c9a5a";

const W = 2048;
const H = 1024;

export function jerseyTextures(layout: JerseyLayout) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const yToPx = (y: number) => (1 - (y - JERSEY.y0) / (JERSEY.y1 - JERSEY.y0)) * H;
  // Pixels per meter round the chest and up it: lettering is squeezed to match.
  const pxPerMX = W / layout.perimeter;
  const pxPerMY = H / (JERSEY.y1 - JERSEY.y0);
  const squeeze = pxPerMX / pxPerMY;
  const cx = W / 2;

  // Fabric.
  ctx.fillStyle = "#f4f5f3";
  ctx.fillRect(0, 0, W, H);

  // Armholes: deep, blue-and-green trimmed, at each side.
  const armhole = (inset: number) => {
    ctx.beginPath();
    for (const u of [layout.sideU, 1 - layout.sideU]) {
      ctx.ellipse(u * W, yToPx(0.31), 0.068 * pxPerMX - inset, 0.122 * pxPerMY - inset, 0, 0, Math.PI * 2);
    }
  };
  ctx.fillStyle = JERSEY_BLUE;
  armhole(-0.012 * pxPerMY);
  ctx.fill();
  ctx.fillStyle = JERSEY_GREEN;
  armhole(-0.0045 * pxPerMY);
  ctx.fill();

  // Collar band all the way round, then the V at the front.
  const vTop = yToPx(JERSEY.y1 + 0.01);
  const vPoint = yToPx(VNECK.pointY);
  const vHalf = (VNECK.half * W) / layout.collar;
  ctx.fillStyle = JERSEY_BLUE;
  ctx.fillRect(0, 0, W, yToPx(JERSEY.y1 - 0.016));
  const vPath = (inset: number) => {
    ctx.beginPath();
    ctx.moveTo(cx - vHalf - inset, vTop);
    ctx.lineTo(cx, vPoint + inset * 1.6);
    ctx.lineTo(cx + vHalf + inset, vTop);
    ctx.closePath();
  };
  ctx.fillStyle = JERSEY_BLUE;
  vPath(0.016 * pxPerMX);
  ctx.fill();
  ctx.fillStyle = JERSEY_GREEN;
  vPath(0.007 * pxPerMX);
  ctx.fill();

  // PACIFICA, arched over the chest.
  ctx.save();
  ctx.translate(cx, yToPx(0.1));
  ctx.scale(squeeze, 1);
  const word = "PACIFICA";
  const fontPx = 0.034 * pxPerMY;
  ctx.font = `900 ${fontPx}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const radius = (0.255 - 0.1) * pxPerMY + fontPx * 0.2;
  const spacing = fontPx * 0.06;
  const widths = [...word].map((c) => ctx.measureText(c).width + spacing);
  const total = widths.reduce((a, b) => a + b, 0);
  let angle = -total / radius / 2;
  for (let i = 0; i < word.length; i += 1) {
    const a = angle + widths[i] / radius / 2;
    ctx.save();
    ctx.rotate(a);
    ctx.translate(0, -radius);
    ctx.lineJoin = "round";
    ctx.lineWidth = fontPx * 0.12;
    ctx.strokeStyle = JERSEY_GREEN;
    ctx.strokeText(word[i], 0, 0);
    ctx.fillStyle = JERSEY_BLUE;
    ctx.fillText(word[i], 0, 0);
    ctx.restore();
    angle += widths[i] / radius;
  }
  ctx.restore();

  // 00, front and back (the back straddles the seam at u = 0).
  const number00 = (x: number, y: number) => {
    ctx.save();
    ctx.translate(x, yToPx(y));
    ctx.scale(squeeze, 1);
    const numPx = 0.1 * pxPerMY;
    ctx.font = `900 ${numPx}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    ctx.lineWidth = numPx * 0.16;
    ctx.strokeStyle = JERSEY_GREEN;
    ctx.strokeText("00", 0, 0);
    ctx.lineWidth = numPx * 0.07;
    ctx.strokeStyle = "#f4f5f3";
    ctx.strokeText("00", 0, 0);
    ctx.fillStyle = JERSEY_BLUE;
    ctx.fillText("00", 0, 0);
    ctx.restore();
  };
  for (const x of [cx, 0, W]) number00(x, x === cx ? 0.1 : 0.17);

  // Cut the V and the armholes out: alpha 0 inside the trim.
  ctx.globalCompositeOperation = "destination-out";
  vPath(0);
  ctx.fill();
  armhole(0);
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  // Mesh fabric: rows of tiny holes, as a bump map.
  const knit = document.createElement("canvas");
  knit.width = 64;
  knit.height = 64;
  const k = knit.getContext("2d")!;
  k.fillStyle = "#fff";
  k.fillRect(0, 0, 64, 64);
  k.fillStyle = "#8a8a8a";
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      k.beginPath();
      k.arc(x * 16 + (y % 2) * 8 + 4, y * 16 + 8, 3.2, 0, Math.PI * 2);
      k.fill();
    }
  }
  const bump = new THREE.CanvasTexture(knit);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(150, 40);
  bump.anisotropy = 8;
  return { map, bump };
}
