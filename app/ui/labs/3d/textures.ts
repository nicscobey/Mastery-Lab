import * as THREE from "three";

// Procedural textures drawn on <canvas>: nothing to download or license.

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext("2d")! };
}

function finish(c: HTMLCanvasElement, options: { color?: boolean; repeat?: [number, number]; anisotropy?: number } = {}) {
  const tex = new THREE.CanvasTexture(c);
  if (options.color !== false) tex.colorSpace = THREE.SRGBColorSpace;
  if (options.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(...options.repeat);
  }
  tex.anisotropy = options.anisotropy ?? 8;
  return tex;
}

/** Fine speckle noise, for roughness variation (grayscale, not color). */
export function noiseTexture(size = 512, base = 150, spread = 60, repeat: [number, number] = [1, 1]) {
  const { c, ctx } = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i += 1) {
    const v = base + (Math.random() - 0.5) * spread;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // A few long, faint wipe marks.
  ctx.strokeStyle = `rgba(${base + spread}, ${base + spread}, ${base + spread}, 0.15)`;
  for (let i = 0; i < 40; i += 1) {
    ctx.lineWidth = 1 + Math.random() * 3;
    ctx.beginPath();
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.random() * 200 - 100, y + Math.random() * 60 - 30, x + Math.random() * 300 - 150, y + Math.random() * 40 - 20);
    ctx.stroke();
  }
  return finish(c, { color: false, repeat });
}

/** Painted cinder-block wall: 400 × 200 mm blocks, running bond. 1 tile = 1.6 m square. */
export function blockWallTexture() {
  const w = 1024;
  const h = 1024;
  const { c, ctx } = canvas(w, h);
  ctx.fillStyle = "#e6e8e6";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i += 1) {
    const v = 214 + Math.floor(Math.random() * 30);
    ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v}, 0.35)`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  ctx.strokeStyle = "#c9ccca";
  ctx.lineWidth = 6;
  const bw = w / 4;
  const bh = h / 8;
  for (let row = 0; row <= 8; row += 1) {
    ctx.beginPath();
    ctx.moveTo(0, row * bh);
    ctx.lineTo(w, row * bh);
    ctx.stroke();
    const offset = row % 2 ? bw / 2 : 0;
    for (let col = 0; col <= 4; col += 1) {
      const x = col * bw + offset;
      ctx.beginPath();
      ctx.moveTo(x, row * bh);
      ctx.lineTo(x, (row + 1) * bh);
      ctx.stroke();
    }
  }
  return finish(c, { repeat: [1, 1] });
}

/** Vinyl composition floor tiles, 300 mm. 1 tile = 1.2 m square. */
export function floorTexture() {
  const size = 1024;
  const { c, ctx } = canvas(size, size);
  const tile = size / 4;
  const shades = ["#c9c3b6", "#cfc9bc", "#c4beb1", "#d2ccc0"];
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) {
      ctx.fillStyle = shades[(i * 3 + j) % 4];
      ctx.fillRect(i * tile, j * tile, tile, tile);
      for (let k = 0; k < 300; k += 1) {
        ctx.fillStyle = `rgba(120, 110, 95, ${Math.random() * 0.25})`;
        ctx.fillRect(i * tile + Math.random() * tile, j * tile + Math.random() * tile, 3, 2);
      }
    }
  }
  ctx.strokeStyle = "rgba(90, 85, 75, 0.35)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * tile, 0);
    ctx.lineTo(i * tile, size);
    ctx.moveTo(0, i * tile);
    ctx.lineTo(size, i * tile);
    ctx.stroke();
  }
  return finish(c, { repeat: [1, 1] });
}

/** A printed label: a white paper rectangle with lines of text. */
export function labelTexture(lines: { text: string; size: number; weight?: number; color?: string }[], options: { width?: number; height?: number; background?: string; border?: string } = {}) {
  const w = options.width ?? 512;
  const h = options.height ?? 256;
  const { c, ctx } = canvas(w, h);
  ctx.fillStyle = options.background ?? "#fbfaf6";
  ctx.fillRect(0, 0, w, h);
  if (options.border) {
    ctx.strokeStyle = options.border;
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, w - 28, h - 28);
  }
  const total = lines.reduce((s, l) => s + l.size * 1.25, 0);
  let y = (h - total) / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const line of lines) {
    ctx.font = `${line.weight ?? 600} ${line.size}px ui-sans-serif, system-ui, Arial, sans-serif`;
    ctx.fillStyle = line.color ?? "#14202b";
    ctx.fillText(line.text, w / 2, y);
    y += line.size * 1.25;
  }
  return finish(c);
}

/**
 * Schellbach stripe: a white band with a blue center line, fused onto the
 * back of the burette (seen through the glass). u runs across the band.
 */
export function schellbachTexture() {
  const { c, ctx } = canvas(64, 16);
  ctx.fillStyle = "#f4f6f8";
  ctx.fillRect(0, 0, 64, 16);
  ctx.fillStyle = "#1b4fb0";
  ctx.fillRect(26, 0, 12, 16);
  return finish(c, { repeat: [1, 1] });
}

/**
 * The Schellbach "cusp": through the curved liquid surface the blue line
 * appears to narrow to a point at the bottom of the meniscus, like two
 * arrowheads meeting. Drawn on a short patch centered on the meniscus.
 */
export function cuspTexture() {
  const w = 64;
  const h = 128;
  const { c, ctx } = canvas(w, h);
  ctx.fillStyle = "#f4f6f8";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#1b4fb0";
  const cx = w / 2;
  const half = 6; // stripe half-width (matches schellbachTexture)
  // Above the meniscus: full stripe narrowing to a point at the center.
  ctx.beginPath();
  ctx.moveTo(cx - half, 0);
  ctx.lineTo(cx + half, 0);
  ctx.lineTo(cx + half, h * 0.3);
  ctx.lineTo(cx, h / 2);
  ctx.lineTo(cx - half, h * 0.3);
  ctx.closePath();
  ctx.fill();
  // Below: widening back out (magnified slightly by the liquid).
  ctx.beginPath();
  ctx.moveTo(cx, h / 2);
  ctx.lineTo(cx + half * 1.15, h * 0.72);
  ctx.lineTo(cx + half * 1.15, h);
  ctx.lineTo(cx - half * 1.15, h);
  ctx.lineTo(cx - half * 1.15, h * 0.72);
  ctx.closePath();
  ctx.fill();
  return finish(c);
}

/** A navy chemistry poster (original design): title, an atom, and simple glassware icons. */
export function posterTexture() {
  const w = 768;
  const h = 1024;
  const { c, ctx } = canvas(w, h);
  ctx.fillStyle = "#0f2747";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(160, 200, 240, 0.25)";
  ctx.lineWidth = 2;
  for (let x = 0; x < w; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.fillStyle = "#e8f1fb";
  ctx.font = "800 92px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("CHEMISTRY", w / 2, 150);
  // Atom.
  ctx.strokeStyle = "#7cc4f0";
  ctx.lineWidth = 7;
  for (let i = 0; i < 3; i += 1) {
    ctx.save();
    ctx.translate(w / 2, 470);
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.ellipse(0, 0, 230, 80, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = "#f0b429";
  ctx.beginPath();
  ctx.arc(w / 2, 470, 34, 0, Math.PI * 2);
  ctx.fill();
  // Erlenmeyer and beaker outlines.
  ctx.strokeStyle = "#e8f1fb";
  ctx.lineWidth = 6;
  const flask = (x: number, y: number, s: number) => {
    ctx.beginPath();
    ctx.moveTo(x - 12 * s, y - 70 * s);
    ctx.lineTo(x - 12 * s, y - 40 * s);
    ctx.lineTo(x - 45 * s, y + 30 * s);
    ctx.lineTo(x + 45 * s, y + 30 * s);
    ctx.lineTo(x + 12 * s, y - 40 * s);
    ctx.lineTo(x + 12 * s, y - 70 * s);
    ctx.stroke();
  };
  flask(190, 840, 1.3);
  ctx.strokeRect(330, 770, 110, 130);
  flask(590, 840, 1.3);
  ctx.font = "600 34px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.fillStyle = "#a9c8e8";
  ctx.fillText("H₂O  ·  NaCl  ·  HCl  ·  NaOH", w / 2, 980);
  return finish(c);
}

/** Bright, out-of-focus daylight seen through the windows. */
export function windowViewTexture() {
  const w = 1024;
  const h = 512;
  const { c, ctx } = canvas(w, h);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#f4f9ff");
  sky.addColorStop(0.55, "#e3eef8");
  sky.addColorStop(1, "#d3e2d8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // Soft blobs: distant trees and buildings, already "blurred".
  for (let i = 0; i < 40; i += 1) {
    const x = Math.random() * w;
    const y = h * (0.55 + Math.random() * 0.3);
    const r = 30 + Math.random() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const green = Math.random() > 0.35;
    g.addColorStop(0, green ? "rgba(150, 180, 150, 0.55)" : "rgba(190, 200, 212, 0.55)");
    g.addColorStop(1, "rgba(220, 230, 235, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return finish(c);
}

/** Large polished floor tiles, 600 mm. 1 tile of texture = 2.4 m square. */
export function polishedFloorTexture() {
  const size = 1024;
  const { c, ctx } = canvas(size, size);
  ctx.fillStyle = "#d7dde3";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 6000; i += 1) {
    const v = 200 + Math.floor(Math.random() * 30);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 8}, 0.25)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
  }
  ctx.strokeStyle = "rgba(150, 160, 170, 0.6)";
  ctx.lineWidth = 3;
  const tile = size / 4;
  for (let i = 0; i <= 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * tile, 0);
    ctx.lineTo(i * tile, size);
    ctx.moveTo(0, i * tile);
    ctx.lineTo(size, i * tile);
    ctx.stroke();
  }
  return finish(c, { repeat: [1, 1] });
}
