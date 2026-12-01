// Rendering quality. "high": glass with real transmission and refraction,
// 2048 shadows, depth of field and ambient occlusion, an 8192-pixel burette
// scale, up to 2× pixel density. "low": see-through (not refracting) glass,
// 1024 shadows, no post-processing, a 4096-pixel scale, 1× pixels.
// Weaker devices start on "low"; the frame-rate monitor also drops to "low"
// if frames fall behind.

export type Quality = "high" | "low";

export function initialQuality(): Quality {
  if (typeof navigator === "undefined") return "high";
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
  return "high";
}
