import * as THREE from "three";

// Salty's Pacifica basketball jersey, painted on a canvas that wraps the
// torso (a lathe: u goes round, with the front at u = 0.5; v goes up). White
// mesh fabric, "PACIFICA" arched across the chest, "00" in blue with a green
// outline, and blue-and-green trim at the V-neck and armholes. The V is cut
// out (transparent) so the white chest fur shows through.

export const JERSEY_BLUE = "#1d5bb8";
export const JERSEY_GREEN = "#2c9a5a";

/** Torso profile, body space: [radius, height] from the waist to the collar. */
export const TORSO = { y0: -0.14, y1: 0.43, sx: 1.14, sz: 0.76 };
export function torsoRadius(y: number) {
  // Waist, chest, then a rounded slope over the shoulders to the collar.
  const t = (y - TORSO.y0) / (TORSO.y1 - TORSO.y0);
  const chest = 0.128 + 0.034 * Math.sin(Math.min(1, t / 0.78) * Math.PI * 0.55);
  const shoulder = Math.max(0, (y - 0.33) / (TORSO.y1 - 0.33));
  return Math.max(0.062, chest * Math.sqrt(Math.max(0, 1 - shoulder ** 2.2 * 0.84)));
}

/** V-neck: depth (height of its point) and half-width at the collar, in u. */
export const VNECK = { pointY: 0.318, halfU: 0.085 };

const W = 2048;
const H = 1024;

export function jerseyTextures() {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const yToPx = (y: number) => (1 - (y - TORSO.y0) / (TORSO.y1 - TORSO.y0)) * H;
  // Horizontal pixels per meter at the front of the chest, against vertical:
  // squeeze lettering so it isn't stretched on the body.
  const pxPerMX = W / (2 * Math.PI * torsoRadius(0.22) * TORSO.sx);
  const pxPerMY = H / (TORSO.y1 - TORSO.y0);
  const squeeze = pxPerMX / pxPerMY;
  const cx = W / 2;

  // Fabric.
  ctx.fillStyle = "#f4f5f3";
  ctx.fillRect(0, 0, W, H);

  // Armhole trim on each side (u = 0.25 and 0.75).
  for (const u of [0.25, 0.75]) {
    const x = u * W;
    const y = yToPx(0.335);
    const rx = 0.055 * pxPerMX * 1.15;
    const ry = 0.09 * pxPerMY;
    ctx.lineWidth = 0.011 * pxPerMY;
    ctx.strokeStyle = JERSEY_BLUE;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 0.004 * pxPerMY;
    ctx.strokeStyle = JERSEY_GREEN;
    ctx.beginPath();
    ctx.ellipse(x, y, rx - 0.008 * pxPerMX, ry - 0.008 * pxPerMY, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Collar band all the way round, then the V at the front.
  const vTop = yToPx(TORSO.y1 + 0.01);
  const vPoint = yToPx(VNECK.pointY);
  const vHalf = VNECK.halfU * W;
  ctx.fillStyle = JERSEY_BLUE;
  ctx.fillRect(0, 0, W, yToPx(TORSO.y1 - 0.022));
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

  // 00
  ctx.save();
  ctx.translate(cx, yToPx(0.1));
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

  // Cut the V out: alpha 0 inside the trim.
  ctx.globalCompositeOperation = "destination-out";
  vPath(0);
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
