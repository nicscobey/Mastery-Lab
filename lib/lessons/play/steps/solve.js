// Whole problems made of steps: watched, filled in one number at a time, or done alone.
import { $, top0, Voice } from "../shell";
import { coefficientText as co, equationText as eqText } from "../../equations";
import { T } from "./chem-text";
import { dia, wireAll } from "./pictures";
import { countTable } from "./widgets";

/* ---------- Helpers ----------
   watch: a solved example, one step at a time. frames: { c: coefficients, on: which ones just changed, hi: row to point at, t: caption, say, d: [rows, arrows] }. */
export const big = (L, c, on = []) => {
  let n = 0;
  return `<p class="eqline beq">${L.split(" -> ")
    .map((x) =>
      x
        .split(" + ")
        .map((f) => {
          const k = n++;
          return T(`${co(c[k]) ? `<span class="${on.includes(k) ? "cnew" : ""}">${frac(c[k])}</span>` : ""}{${f}}`);
        })
        .join(" + "),
    )
    .join(' <span class="arr">→</span> ')}</p>`;
};
export const frac = (n) => (n % 1 ? `<span class="fr"><span>${n * 2}</span><span>2</span></span>` : co(n));
export const watch = (h, L, frames, units) => {
  const pic = (f) =>
    `<ol class="four4">${["Count", "Choose", "Change", "Verify"].map((x, k) => `<li class="${k + 1 === f.s ? "on" : k + 1 < f.s ? "ok" : ""}">${x}</li>`).join("")}</ol>${big(L, f.c, f.on)}<div class="wk"><div>${countTable(L, f.c, units, f.hi)}</div><div class="wn">${f.d ? dia(...f.d, "sm") : ""}<p>${T(f.t)}</p></div></div>`;
  return {
    h,
    say: frames[0].say,
    frames,
    fig: () => pic(frames[0]),
    on: (el, ready) => {
      let n = 0;
      const F = $(".foot", el),
        G = $(".fig", el);
      F.insertAdjacentHTML("beforeend", '<button class="b bk" hidden>Back a step</button><button class="b main act">Next step</button>');
      const B = $(".bk", F),
        A = $(".act", F);
      const show = () => {
        G.innerHTML = pic(frames[n]);
        wireAll(G);
        Voice.say(frames[n].say);
        B.hidden = !n;
        const end = n === frames.length - 1;
        A.hidden = end;
        if (end) {
          A.classList.remove("main");
          if (!$(".next", F)) ready();
        }
      };
      A.onclick = () => {
        $(".jump", F)?.remove();
        n++;
        show();
        top0();
      };
      B.onclick = () => {
        n--;
        A.classList.add("main");
        $(".next", F)?.remove();
        show();
      };
    },
  };
};
/* guided: the student fills in one coefficient at a time, beside the count table. steps: { k: which boxes, to: coefficients after, ask, why, hint, bad: { wrong number: reason }, sk } */
export const boxes = (L, c, k) => {
  let n = 0,
    b = 0;
  return L.split(" -> ")
    .map((x) =>
      x
        .split(" + ")
        .map((f) => {
          const i = n++;
          return k.includes(i)
            ? `<span class="cof">${c[i] % 1 ? `<span class="fr"><span>#${b++}</span><span>2</span></span>` : `#${b++}`} {${f}}</span>`
            : `<span class="cof">${co(c[i]) ? frac(c[i]) : ""}{${f}}</span>`;
        })
        .join(" + "),
    )
    .join(' <span class="arr">→</span> ');
};
export const F = (L) => L.replace(/ -> | \+ /g, "|").split("|");
export const guided = (h, L, steps, o = {}) => {
  let c = F(L).map(() => 1);
  const at = steps.map((s) => {
    const was = c;
    if (s.to) c = s.to;
    return was;
  });
  return {
    h,
    eq: L,
    fig: (i) => countTable(L, i < steps.length ? at[i] : c, o.units, steps[i]?.hi),
    yes: o.yes,
    st: steps.map((s, i) =>
      s.to
        ? {
            w: "fill",
            lab: "Step " + (i + 1),
            html: boxes(L, s.to, s.k),
            labels: s.k.map((k) => "Coefficient of " + F(L)[k]),
            a: s.k.map((k) => (s.to[k] % 1 ? s.to[k] * 2 : s.to[k])),
            miss: (v) => s.bad?.[v[0]] || "",
            bad: s.bad,
            sum: big0(L, s.to),
            sk: "bal",
            ...s,
          }
        : { lab: "Step " + (i + 1), ...s },
    ),
  };
};
export const big0 = (L, c) => (c.some((x) => x % 1) ? big(L, c).replace(/<p[^>]*>|<\/p>/g, "") : `{${eqText(L, c)}}`);
/* solo: every coefficient at once */
export const solo = (h, L, a, why, o = {}) => ({
  w: "bal",
  ask: h,
  L,
  a,
  why: `${why} So it's {${eqText(L, a)}}.`,
  hint: o.hint || why,
  sum: `{${eqText(L, a)}}`,
  sk: o.sk || "bal",
  units: o.units,
  tally: o.tally,
});
export const start = (opts, a, why, miss) => ({
  w: "pick",
  ask: "Which element should you balance first?",
  opts,
  a,
  why,
  miss,
  sk: "start",
  sum: `Start with ${opts[a]}.`,
});
export const counts = (f, A, why, bad) => ({
  w: "fill",
  sk: "paren",
  ask: "How many atoms of each element?",
  html: A.map(([e], n) => `<span class="cof">{${e}} #${n}</span>`).join(" &nbsp; "),
  nm: A.map((x) => x[0]),
  a: A.map((x) => x[1]),
  labels: A.map((x) => x[0] + " atoms"),
  why,
  hint: "Multiply the coefficient, the subscript, and the subscript outside the parentheses.",
  sum: `{${f}}: ${A.map(([e, n]) => `${n} {${e}}`).join(", ")}`,
  miss: bad,
});
export const isBal = (a, why) => ({
  w: "pick",
  sk: "check",
  ask: "Is the equation balanced?",
  opts: ["Balanced", "Not balanced"],
  a,
  why,
  sum: ["It's <b>balanced</b>.", "It's <b>not balanced</b>."][a],
});
