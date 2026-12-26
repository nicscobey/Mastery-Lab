// Every picture: arrows between numbers, molecules, and atoms that move.
import { $, $$, still, Voice } from "../shell";
import { coefficientText as co } from "../../equations";
import { T } from "./chem-text";

/* ---------- Lines of chemistry with arrows drawn between their pieces ----------
   rows: { l: label, t: text }. In t, [id.look|text] marks a piece. w: "a>b a>c:gold" draws arrows between pieces. */
export const pieces = (t) =>
  T(
    t.replace(
      /\[([\w-]*)((?:\.[\w-]+)*)\|([^\]]*)\]/g,
      (_, id, c, x) => `<span class="tk${c.replace(/\./g, " ")}"${id ? ` data-i="${id}"` : ""}>${x}</span>`,
    ),
  );
export const dia = (rows, w = "", cls = "") =>
  `<div class="dia ${cls}" data-w="${w}">${rows.map((r) => `<div class="drow${[...w.matchAll(/>(\w+)/g)].some((m) => r.t.includes(`[${m[1]}.`)) ? " below" : ""}">${r.l !== undefined ? `<span class="dl0">${T(r.l)}</span>` : ""}<div class="dt">${pieces(r.t)}</div></div>`).join("")}</div>`;
export function wire(m) {
  const L = m.dataset.w.split(" ").filter(Boolean);
  let sv = $("svg.wires", m);
  if (!sv) {
    m.insertAdjacentHTML("beforeend", '<svg class="wires" aria-hidden="true"></svg>');
    sv = $(".wires", m);
  }
  const o = m.getBoundingClientRect();
  if (!o.width) return;
  const at = (i) => {
    const q = $(`[data-i="${i}"]`, m)?.getBoundingClientRect();
    return q && { x: q.left - o.left + q.width / 2, t: q.top - o.top, b: q.bottom - o.top };
  };
  sv.innerHTML = L.map((x, n) => {
    const [p, col = "navy"] = x.split(":"),
      [a, b] = p.split(">").map(at);
    if (!a || !b) return "";
    const same = Math.abs(a.t - b.t) < 14,
      y0 = same ? a.t - 1 : a.b + 1,
      y1 = b.t - 2,
      h = same ? -26 : (y1 - y0) * 0.55;
    return `<g class="wr c-${col} ${still || m._ro ? "" : "new"}" style="--d:${n * 0.35}s"><path class="ln0" pathLength="1" d="M${a.x} ${y0} C${a.x} ${y0 + h} ${b.x} ${same ? y1 + h : y1 - h} ${b.x} ${y1 - (same ? 1 : 3)}"/><path class="tip" d="M${b.x - 6} ${y1 - 8} L${b.x} ${y1} L${b.x + 6} ${y1 - 8}"/></g>`;
  }).join("");
  if (!m._ro) {
    let w = m.offsetWidth,
      h = m.offsetHeight;
    m._ro = new ResizeObserver(() => {
      if (m.offsetWidth !== w || m.offsetHeight !== h) {
        w = m.offsetWidth;
        h = m.offsetHeight;
        wire(m);
      }
    });
    m._ro.observe(m);
  }
}
/* Left and right side of an equation as two diagrams: side by side, or stacked on a phone. */
export const halves = (a, b, cls = "sm") => `<div class="halves">${dia(...a, cls)}<span class="arr">→</span>${dia(...b, cls)}</div>`;
export const wireAll = (el) => requestAnimationFrame(() => $$(".dia", el).forEach((m) => m._ro || wire(m)));

/* ---------- Atoms that really move. Each atom: [symbol, x, y, x after, y after]. The same atoms are in both pictures. ---------- */
export const COL = {
  H: ["#fff", 13],
  O: ["#e2574a", 24],
  C: ["#5a616b", 24, 1],
  Na: ["#a78bd9", 26],
  Cl: ["#6cc07a", 26],
  Fe: ["#cf8a55", 28],
  Cu: ["#e0a06a", 28],
  SO4: ["#ffd25e", 34],
  Ag: ["#c3ccd6", 28],
  Br: ["#b5583a", 27, 1],
  K: ["#8f7bd0", 28],
  NO3: ["#8db7e8", 32],
  S: ["#f0d44c", 26],
  N: ["#4f7fd1", 23, 1],
  Mg: ["#a9c3a0", 27],
  OH: ["#f2a59c", 28],
};
export const atom = ([e, x, y], n, o = {}) => {
  const [b, c = ""] = e.split("^"),
    [f, r, lt] = COL[b];
  return `<g class="at" data-n="${n}" style="transform:translate(${x}px,${y}px)"><g class="${o.drift ? "drift" : ""}" style="--k:${n}"><circle r="${r}" fill="${f}" stroke="#1a1f26" stroke-width="1.5"/><text text-anchor="middle" y="5" font-size="${b.length > 2 ? 15 : b === "H" ? 13 : 16}" font-weight="700" fill="${lt ? "#fff" : "#1a1f26"}">${b.replace(/\d/, (d) => "₀₁₂₃₄"[d])}${c ? `<tspan dy="-6" font-size="12">${c.replace("-", "−")}</tspan>` : ""}</text></g></g>`;
};
export const scene = (id) => {
  const s = SCENES[id];
  return `<div class="scene" data-s="${id}"><svg viewBox="0 0 640 180" role="img" aria-label="${s.alt}">${s.at.map((a, n) => atom(a, n)).join("")}</svg><p class="eqline scq">${T(s.eq[0])} <span class="arr">→</span> ${T(s.eq[1])}</p></div>`;
};
/* Button that runs the reaction. ready() lets the student go on. */
export const react =
  (say, label = "React") =>
  (el, ready) => {
    const F = $(".foot", el),
      box = $(".scene", el),
      s = SCENES[box.dataset.s];
    let on = false;
    el._told = 0;
    F.insertAdjacentHTML("beforeend", `<button class="b main act">${label}</button>`);
    const b = $(".act", F);
    b.onclick = () => {
      on = !on;
      box.classList.toggle("done", on);
      $$(".at", box).forEach((g, n) => {
        const a = s.at[n];
        g.style.transform = `translate(${a[on ? 3 : 1]}px,${a[on ? 4 : 2]}px)`;
      });
      b.textContent = on ? "Show it again" : label;
      if (on && !el._told) {
        el._told = 1;
        if (say) Voice.say(say);
        const c = $(".cap .after", el);
        if (c) c.hidden = false;
        b.classList.remove("main");
        ready();
      }
    };
  };
export const y = 90,
  SCENES = {
    co: {
      alt: "Two carbon monoxide molecules and one oxygen molecule",
      eq: ["{2CO + O2}", "{2CO2}"],
      at: [
        ["C", 90, y, 166, y],
        ["O", 136, y, 120, y],
        ["C", 250, y, 456, y],
        ["O", 296, y, 410, y],
        ["O", 440, y, 212, y],
        ["O", 486, y, 502, y],
      ],
    },
  };

/* ---------- Molecules drawn as balls. Each atom: symbol, x, y. ---------- */
export const MOL = {
  CO: "C 0 0 O 40 0",
  O2: "O 0 0 O 42 0",
  CO2: "O 0 0 C 40 0 O 80 0",
  CO3: "O 0 0 C 40 0 O 80 0 O 40 42",
  CS2: "S 0 0 C 44 0 S 88 0",
  SO2: "O 0 18 S 38 0 O 76 18",
  NO: "N 0 0 O 40 0",
  NO2: "O 0 18 N 36 0 O 72 18",
};
export const mol = (f) => {
  const A = [...MOL[f].matchAll(/([A-Z][a-z]?) (\d+) (\d+)/g)].map((m) => [m[1], +m[2], +m[3]]),
    R = 26,
    w = Math.max(...A.map((a) => a[1])) + 2 * R,
    h = Math.max(...A.map((a) => a[2])) + 2 * R;
  return `<svg class="mol" style="--w:${w}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${f}">${A.map(([e, x, y0]) => `<circle cx="${x + R}" cy="${y0 + R}" r="${COL[e][1]}" fill="${COL[e][0]}" stroke="#1a1f26" stroke-width="1.5"/><text x="${x + R}" y="${y0 + R + 6}" text-anchor="middle" font-size="16" font-weight="700" fill="${COL[e][2] ? "#fff" : "#1a1f26"}">${e}</text>`).join("")}</svg>`;
};
export const gone =
  '<svg class="mol" style="--w:52" viewBox="0 0 52 52" role="img" aria-label="a missing oxygen atom"><circle cx="26" cy="26" r="23" fill="#fff" stroke="#b42318" stroke-width="2.5" stroke-dasharray="5 4"/><text x="26" y="33" text-anchor="middle" font-size="20" font-weight="700" fill="#b42318">?</text></svg>';
/* sides: [[formula, how many], ...] for the left and the right */
export const molRow = (a, b, extra = "") => {
  const s = (L) =>
    L.map(([f, n]) => `<div class="mg"><div>${mol(f).repeat(n)}</div><b>${T(`{${co(n)}${f}}`)}</b></div>`).join(
      '<span class="pl0">+</span>',
    );
  return `<div class="mrow">${s(a)}<span class="arr">→</span>${s(b)}${extra}</div>`;
};

export const wrongRight = (who, a, b) =>
  `<div class="ba"><div class="sol wrong"><div class="dl hd"><b>${who}'s work</b></div>${a.map((x) => `<div class="dl"><span>${T(x)}</span></div>`).join("")}</div><div class="sol"><div class="dl hd"><b>Fixed</b></div>${b.map((x) => `<div class="dl"><span>${T(x)}</span></div>`).join("")}</div></div>`;
