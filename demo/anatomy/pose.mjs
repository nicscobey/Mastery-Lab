// How the arms lie. Both models were made standing, arms a little forward: on
// the table the hands would float. Here each arm is turned at the shoulder,
// elbow and wrist until its elbow, wrist and hand rest on the table, skin,
// muscles and bones alike. Millimeters, for regions.mjs.
const dot = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]), mul = (A, B) => A.map((r) => [0, 1, 2].map((k) => r[0] * B[0][k] + r[1] * B[1][k] + r[2] * B[2][k])), turned = (M) => [0, 1, 2].map((i) => [0, 1, 2].map((k) => M[k][i]));
const add = (a, b) => a.map((x, i) => x + b[i]), sub = (a, b) => a.map((x, i) => x - b[i]);
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The body to a limb's own upright frame: turned as limb() in regions.mjs does. */
const frame = (T, P) => { const c = Math.cos(T), s = Math.sin(T), C = Math.cos(P), S = Math.sin(P); return [[c, s, 0], [-s * C, c * C, -S], [-s * S, c * S, C]]; };
const about = (k, a) => { const c = Math.cos(a), s = Math.sin(a), d = 1 - c, [x, y, z] = k; return [[c + x * x * d, x * y * d - z * s, x * z * d + y * s], [x * y * d + z * s, c + y * y * d, y * z * d - x * s], [x * z * d - y * s, y * z * d + x * s, c + z * z * d]]; };
/** Part of the way from one turn to another. */
function between(A, B, t) {
  if (t <= 0) return A; if (t >= 1) return B;
  const R = mul(B, turned(A)), a = Math.acos(Math.max(-1, Math.min(1, (R[0][0] + R[1][1] + R[2][2] - 1) / 2)));
  if (a < 1e-6) return A;
  const k = [R[2][1] - R[1][2], R[0][2] - R[2][0], R[1][0] - R[0][1]].map((x) => x / (2 * Math.sin(a)));
  return mul(about(k, a * t), A);
}
const ONE = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], flip = (p) => [-p[0], p[1], p[2]];

/**
 * `was`: the arm and forearm as modeled ({ at, tilt, pitch }); `tilts`: how far out they lie; `joints`: shoulder in the arm's own frame, elbow and wrist as heights in the forearm's; `back`: the table; `front`: the table once the body is turned over.
 * Gives the posed skin, a way to pose the parts inside, and where everything ended up.
 */
export function pose(skin, { was, tilts, joints, back, front }) {
  const Fa = frame(was.arm.tilt, was.arm.pitch), Ff = frame(was.forearm.tilt, was.forearm.pitch);
  const inArm = (p) => dot(Fa, sub(p, was.arm.at)), inFore = (p) => dot(Ff, sub(p, was.forearm.at));
  const S = add(was.arm.at, dot(turned(Fa), joints.shoulder)), E = add(was.forearm.at, dot(turned(Ff), [0, joints.elbow, 0])), W = add(was.forearm.at, dot(turned(Ff), [0, joints.wrist, 0]));
  const N = skin.v.length / 3, V = (i) => skin.v.slice(i * 3, i * 3 + 3);
  // How much each point of the skin belongs to an arm: all of it below the armpit, none on the trunk, and smoothly between.
  const to = Array.from({ length: N }, () => new Set()); for (let i = 0; i < skin.f.length; i += 3) for (let k = 0; k < 3; k += 1) { to[skin.f[i + k]].add(skin.f[i + ((k + 1) % 3)]); to[skin.f[i + k]].add(skin.f[i + ((k + 2) % 3)]); }
  const arms = [1, -1].map((side) => {
    const own = Array.from({ length: N }, (_, i) => (side > 0 ? V(i) : flip(V(i)))), at = own.map(inArm), low = own.map(inFore);
    let seed = -1, far = 1e9; low.forEach((p, i) => { const d = Math.hypot(p[0], p[1], p[2]); if (d < 90 && d < far) { far = d; seed = i; } });
    // Up to the armpit: as high as it goes without spilling onto the trunk.
    let is, pit = 110;
    for (; pit > -90; pit -= 8) { is = new Uint8Array(N); const todo = [seed]; is[seed] = 1; let ok = true; while (todo.length && ok) { const i = todo.pop(); for (const j of to[i]) if (!is[j] && at[j][1] < pit) { is[j] = 1; todo.push(j); if (own[j][0] < 110) ok = false; } } if (ok) break; }
    pit -= 14; for (let i = 0; i < N; i += 1) if (at[i][1] > pit) is[i] = 0;
    console.log("armpit", side, pit);
    let w = Float64Array.from(is); const free = [];
    for (let i = 0; i < N; i += 1) {
      const [x, y, z] = at[i]; if (is[i] || x < -86 || y < pit - 30 || y > 178 || Math.hypot(x, z) > 150) continue;
      w[i] = step(178, 118, y) * step(-86, -24, x);
      if (x < -18 || y < pit) free.push(i);
    }
    const near = new Map(free.map((i) => { const l = [...to[i]].map((j) => [j, 1 / (Math.hypot(...sub(own[i], own[j])) + 0.3)]), all = l.reduce((s, [, k]) => s + k, 0); return [i, l.map(([j, k]) => [j, k / all])]; }));
    for (let r = 0; r < 500; r += 1) { const n = w.slice(); for (const i of free) { let s = 0; for (const [j, k] of near.get(i)) s += w[j] * k; n[i] = s; } w = n; }
    return { side, own, w, low, is };
  });
  // The hand, opened flat: how far the middle of it (between its back and its palm) stands off the palm's own line, smoothed, is taken out of everything in it.
  const CELL = 3, line = (g, y) => g.p + g.q * y;
  const flats = arms.map(({ low, is }) => {
    const zs = new Map(), put = (x, y, z) => { const k = `${Math.round(x / CELL)},${Math.round(y / CELL)}`, c = zs.get(k); if (!c) zs.set(k, [z, z]); else { c[0] = Math.min(c[0], z); c[1] = Math.max(c[1], z); } };
    for (let i = 0; i < skin.f.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => low[skin.f[i + k]]); if (!is[skin.f[i]] || Math.min(a[1], b[1], c[1]) > joints.wrist + 10) continue;
      const n = Math.ceil(Math.max(Math.hypot(...sub(a, b)), Math.hypot(...sub(b, c)), Math.hypot(...sub(a, c))) / 2) + 1;
      for (let u = 0; u <= n; u += 1) for (let v = 0; v <= n - u; v += 1) { const p = u / n, q = v / n, t = 1 - p - q; put(a[0] * t + b[0] * p + c[0] * q, a[1] * t + b[1] * p + c[1] * q, a[2] * t + b[2] * p + c[2] * q); }
    }
    const mid = [...zs].map(([k, [lo, hi]]) => { const [x, y] = k.split(",").map(Number); return [x * CELL, y * CELL, (lo + hi) / 2]; });
    const palm = mid.filter(([, y]) => y < joints.wrist - 5 && y > joints.wrist - 75), n = palm.length, my = palm.reduce((s, p) => s + p[1], 0) / n, mz = palm.reduce((s, p) => s + p[2], 0) / n;
    const q = palm.reduce((s, p) => s + (p[1] - my) * (p[2] - mz), 0) / palm.reduce((s, p) => s + (p[1] - my) ** 2, 0), g = { p: mz - q * my, q };
    const cells = new Map(mid.map(([x, y, z]) => [`${Math.round(x / CELL)},${Math.round(y / CELL)}`, z - line(g, y)]));
    const near = (x, y, wide) => { let s = 0, w = 0; const X = Math.round(x / CELL), Y = Math.round(y / CELL), R = Math.ceil((wide * 2.5) / CELL); for (let i = -R; i <= R; i += 1) for (let j = -R; j <= R; j += 1) { const c = cells.get(`${X + i},${Y + j}`); if (c === undefined) continue; const e = Math.exp(-((x - (X + i) * CELL) ** 2 + (y - (Y + j) * CELL) ** 2) / (2 * wide * wide)); s += c * e; w += e; } return w > 1e-6 ? s / w : 0; };
    return (x, y) => (y > joints.wrist - 8 ? 0 : step(joints.wrist - 8, joints.wrist - 50, y) * 0.9 * near(x, y, 5));
  });
  const depth = turned(Ff).map((r) => r[2]);
  const flat = (p, y, side = 0) => { if (y > joints.wrist - 8) return p; const [x] = inFore(p), d = flats[side](x, y); return p.map((v, k) => v - depth[k] * d); };
  arms.forEach((a, k) => { a.low.forEach((q, i) => { if (a.is[i]) a.own[i] = flat(a.own[i], q[1], k); }); });
  let turns;
  const move = (p, w1, w2, w3) => {
    const { Qa, Qf, Qh, E1, W1 } = turns;
    if (w3 > 0) return add(W1, dot(between(Qf, Qh, w3), sub(p, W)));
    if (w2 > 0) return add(E1, dot(between(Qa, Qf, w2), sub(p, E)));
    return add(S, dot(between(ONE, Qa, w1), sub(p, S)));
  };
  const atElbow = (y) => step(joints.elbow + 42, joints.elbow - 42, y), atWrist = (y) => step(joints.wrist + 24, joints.wrist - 24, y);
  const set = (a, f, h) => { const Qa = mul(turned(frame(tilts[0], a)), Fa), Qf = mul(turned(frame(tilts[1], f)), Ff), E1 = add(S, dot(Qa, sub(E, S))); turns = { Qa, Qf, Qh: mul(turned(frame(tilts[1], h)), Ff), E1, W1: add(E1, dot(Qf, sub(W, E))) }; };
  // Each joint in turn, until what's below it touches the table.
  const [one] = arms, mine = one.own.map((p, i) => ({ p, y: one.low[i][1], i })).filter(({ i }) => one.is[i]);
  const lowest = (from, upto) => { let z = 1e9; for (const { p, y } of mine) if (y > from && y < upto) z = Math.min(z, move(p, 1, atElbow(y), atWrist(y))[2]); return z; };
  const solve = (fn, goal) => { let lo = -1.2, hi = 1.2; for (let i = 0; i < 40; i += 1) { const m = (lo + hi) / 2; if (fn(m) < goal) lo = m; else hi = m; } return (lo + hi) / 2; };
  let a = 0, f = 0, h = 0;
  for (let r = 0; r < 4; r += 1) {
    a = solve((x) => { set(x, f, h); return lowest(joints.elbow - 30, joints.elbow + 60); }, back + 2);
    f = solve((x) => { set(a, x, h); return lowest(joints.wrist - 20, joints.wrist + 40); }, back + 3);
    h = solve((x) => { set(a, f, x); return lowest(-400, joints.wrist - 60); }, back + 2);
  }
  set(a, f, h);
  const v = [...skin.v], arm = new Float32Array(N);
  for (const { side, own, w, low } of arms) for (let i = 0; i < N; i += 1) {
    if (w[i] < 0.002) continue;
    const all = w[i] > 0.998, p = move(own[i], w[i], all ? atElbow(low[i][1]) : 0, all ? atWrist(low[i][1]) : 0);
    const q = side > 0 ? p : flip(p); for (let k = 0; k < 3; k += 1) v[i * 3 + k] = q[k]; arm[i] = side * w[i];
  }
  // Turned over, the arms reach forward from the shoulder, down to the table.
  const axis = [Math.cos(tilts[0]), Math.sin(tilts[0]), 0], highest = (t) => { let z = -1e9; const R = about(axis, t); for (const { p, y } of mine) z = Math.max(z, add(S, dot(R, sub(move(p, 1, atElbow(y), atWrist(y)), S)))[2]); return z; };
  let lo = -1.5, hi = 0; for (let i = 0; i < 40; i += 1) { const m = (lo + hi) / 2; if (highest(m) > front - 2) lo = m; else hi = m; }
  const place = { arm: { at: add(S, dot(turns.Qa, sub(was.arm.at, S))), tilt: tilts[0], pitch: a }, forearm: { at: add(turns.E1, dot(turns.Qf, sub(was.forearm.at, E))), tilt: tilts[1], pitch: f } };
  /** Something inside the left arm: a bone is stiff, the rest bends with the joints. */
  const inside = (m, stiff = null) => { const o = []; for (let i = 0; i < m.v.length; i += 3) { const q = m.v.slice(i, i + 3), y = inFore(q)[1], p = flat(q, y); o.push(...move(p, stiff ? 1 : step(178, 118, inArm(p)[1]), stiff ? +(stiff !== "humerus") : atElbow(y), stiff ? +(stiff === "hand") : atWrist(y))); } return { ...m, v: o }; };
  return { skin: { v, f: skin.f }, arm, inside, flat: flats[0], shoulder: S, axis, prone: (lo + hi) / 2, place };
}
