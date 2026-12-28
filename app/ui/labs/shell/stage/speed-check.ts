// How fast this computer's graphics are, found out while the student reads
// the start card. Safari doesn't say what graphics a computer has, so Auto
// used to open the lab on Medium, find it too slow, and set it up again on
// Low: more than half of the first opening.

/** Pixels each way, and rounds of arithmetic for each one: about what a frame of the bright room asks for, many times smaller. */
const SIZE = 1024;
const ROUNDS = 256;
/** The quickest of these counts: graphics that were idle take a moment to get up to speed. */
const TRIES = 5;
/** Give up after this long (a busy computer): the lab then finds out as it opens. */
const PATIENCE = 1500;

/**
 * Slower than this (milliseconds) and the bright room can't reach 40 frames a
 * second on Medium. The Intel Iris Plus of a 2020 MacBook Pro takes 16 to 24,
 * and is about twice too slow. Set so that a computer has to be clearly too
 * slow: one that's near the line finds out as the lab opens.
 */
const TOO_SLOW = 13;
/** Whether what the test found rules out Medium. Not knowing doesn't. */
export const tooSlowForMedium = (ms: number | null) => ms !== null && ms > TOO_SLOW;

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform float seed;
out vec4 color;
void main() {
  vec3 p = vec3(gl_FragCoord.xy * 0.01, seed);
  for (int i = 0; i < ${ROUNDS}; i++) p = fract(sin(p.yzx * 1.7 + p) * 3.1 + sqrt(abs(p.zxy)) * 0.7);
  color = vec4(p, 1.0);
}`;

const pause = () => new Promise((r) => setTimeout(r, 0));

/** Milliseconds for one drawing of the test picture, or null if it couldn't be told. The page is never held up. */
export async function graphicsSpeed(): Promise<number | null> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const gl = canvas.getContext("webgl2", { powerPreference: "high-performance", antialias: false, depth: false });
  if (!gl) return null;
  try {
    const program = gl.createProgram()!;
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    const began = performance.now();
    // Asked for its result too early, the browser holds the page up until it's made.
    const ahead = gl.getExtension("KHR_parallel_shader_compile");
    while (ahead && !gl.getProgramParameter(program, ahead.COMPLETION_STATUS_KHR)) {
      if (performance.now() - began > PATIENCE) return null;
      await pause();
    }
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const seed = gl.getUniformLocation(program, "seed");
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIZE, SIZE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
    gl.viewport(0, 0, SIZE, SIZE);
    let best = Infinity;
    for (let i = 0; i < TRIES; i += 1) {
      const from = performance.now();
      gl.uniform1f(seed, i * 0.37);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return null;
      gl.flush();
      while (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) {
        if (performance.now() - began > PATIENCE) return null;
        await pause();
      }
      gl.deleteSync(sync);
      best = Math.min(best, performance.now() - from);
    }
    return best;
  } catch {
    return null;
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
