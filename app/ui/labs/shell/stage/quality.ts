// Rendering quality.
// "high": refracting glass, textures, ambient occlusion, depth of field,
//   4× anti-aliasing, up to 2× pixel density (sharp on Retina screens).
// "medium": the same look at 1.35× pixels with lighter anti-aliasing and
//   half-resolution ambient occlusion: much faster on high-DPI screens.
// "low": see-through (not refracting) glass, no post-processing, 1× pixels.
// Weaker devices start on "low". On "Auto", the lab checks its speed behind
// the loading card and steps down before the student sees it (lab-loading.tsx);
// after Start, sustained slow frames step down one level at a time. For
// a day, the next lab starts from there.

export type Quality = "high" | "medium" | "low";
export type GraphicsSetting = "auto" | Quality;

/** Glass refraction, full-size textures and post-processing (everything but "low"). */
export const isRich = (q: Quality) => q !== "low";

export function stepDown(q: Quality): Quality {
  return q === "high" ? "medium" : "low";
}

const REMEMBERED = "lab.graphics.auto";
const A_DAY = 24 * 60 * 60 * 1000;

/** What Auto stepped down to, kept for a day: a computer that was only busy today gets another try tomorrow. Null forgets it. */
export function rememberAuto(level: Quality | null, now = Date.now()) {
  try {
    if (level) window.localStorage.setItem(REMEMBERED, `${level} ${now}`);
    else window.localStorage.removeItem(REMEMBERED);
  } catch {
    // No storage (a locked-down browser): it's found out again next time.
  }
}
export function rememberedAuto(now = Date.now()): Quality | null {
  try {
    const [level, at] = (window.localStorage.getItem(REMEMBERED) ?? "").split(" ");
    const age = now - Number(at);
    return (level === "medium" || level === "low") && age >= 0 && age < A_DAY ? level : null;
  } catch {
    return null;
  }
}

export function initialQuality(): Quality {
  if (typeof navigator === "undefined") return "high";
  const known = rememberedAuto();
  if (known) return known;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const touchOnly = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  if (cores <= 4 || memory <= 4 || touchOnly) return "low";
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return "low";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    // Software renderers can't keep up with transmission and post-processing.
    if (/swiftshader|llvmpipe|software/i.test(renderer)) return "low";
  } catch {
    return "low";
  }
  // High-DPI (Retina) screens: full quality means 4× the pixels; start on medium.
  return (window.devicePixelRatio ?? 1) > 1.4 ? "medium" : "high";
}
