// The pictures: recipes, molecules, batches, and arrows from where a number is to where it gets used.
import { $, $$, still } from "../shell";
import { both, questionText, recipeOf, wrongNumbers } from "../../mole-ratios/chem";
const ball = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="#1a1f26" stroke-width="1.5"/>`;
const pic = (label, body) => `<svg viewBox="0 0 48 40" role="img" aria-label="${label}">${body}</svg>`;
const N = "#5b8def";
export const ART = {
  mix: pic(
    "bag of mix",
    '<path d="M12 9h24l3 27H9z" fill="#d9a35b" stroke="#1a1f26" stroke-width="1.5"/><path d="M12 9l3-5h18l3 5z" fill="#b5793a" stroke="#1a1f26" stroke-width="1.5"/>',
  ),
  egg: pic("egg", '<path d="M24 5c7 0 12 11 12 18a12 12 0 0 1-24 0C12 16 17 5 24 5z" fill="#fff4e0" stroke="#1a1f26" stroke-width="1.5"/>'),
  waffle: pic(
    "waffle",
    '<rect x="8" y="4" width="32" height="32" rx="7" fill="#f2b84b" stroke="#1a1f26" stroke-width="1.5"/><path d="M18.500 5v30M29.500 5v30M9 14.500h30M9 25.500h30" stroke="#b5793a" stroke-width="2.500"/>',
  ),
  n2: pic("nitrogen", ball(17, 20, 11, N) + ball(32, 20, 11, N)),
  h2: pic("hydrogen", ball(18, 20, 8.5, "#fff") + ball(31, 20, 8.5, "#fff")),
  nh3: pic("ammonia", ball(12, 25, 7, "#fff") + ball(36, 25, 7, "#fff") + ball(24, 32, 7, "#fff") + ball(24, 17, 11, N)),
  o2: pic("oxygen", ball(17, 20, 11, "#d8372a") + ball(32, 20, 11, "#d8372a")),
  h2o: pic("water", ball(13, 28, 7, "#fff") + ball(35, 28, 7, "#fff") + ball(24, 17, 11, "#d8372a")),
  co2: pic("carbon dioxide", ball(9, 20, 8, "#d8372a") + ball(39, 20, 8, "#d8372a") + ball(24, 20, 9, "#4a4f57")),
  c3h8: pic(
    "propane",
    ball(9, 23, 7, "#fff") + ball(39, 23, 7, "#fff") + ball(15, 18, 8, "#4a4f57") + ball(33, 18, 8, "#4a4f57") + ball(24, 23, 8, "#4a4f57"),
  ),
};
export const things = (r, x, n) => `${n} ${r.unit}${x[4] && n === 1 ? x[1].replace(/s$/, "") : x[4] || x[1]}`;
/* The recipe, always on screen. know = navy, want = green, the rest fades. The big numbers are where arrows start. */
export function recipe(key, know, want, bad) {
  if (bad === "flip") return recipe(key, know, want).replace(/data-f="([ab])"/g, (_, x) => `data-f="${x === "a" ? "b" : "a"}"`);
  if (bad)
    return recipe(key, know, want)
      .replace(/<i class="ghost"[^>]*>1<\/i>/g, "")
      .replace(/<i data-f="(\w)">(\d)<\/i>(\s*[^<]*)<span class="sb">/g, '<i>$2</i>$3<span class="sb" data-f="$1">');
  const r = recipeOf(key),
    food = key === "waffle";
  return `<div class="rec${food ? " food" : ""}">${r.i
    .map((x, j) => {
      const src = j === know ? ' data-f="a"' : j === want ? ' data-f="b"' : "";
      return `${j ? `<span class="op">${j === r.cut ? "→" : "+"}</span>` : ""}<div class="ing${j === know ? " know" : j === want ? " want" : know !== undefined ? " off" : ""}">${ART[x[3]]}${x[2] ? `<small>${x[2]}</small>` : ""}<strong>${x[0] > 1 || food ? `<i${src}>${x[0]}</i>` : src ? `<i class="ghost"${src}>1</i>` : ""}${food ? " " : ""}${x[1].replace(/[₀-₉]+/g, '<span class="sb">$&</span>')}</strong></div>`;
    })
    .join("")}</div>`;
}
/* ---------- Arrows: from where a number is, to where it gets used ---------- */
export function wire(host, keys) {
  const fl = $(".flow", host);
  if (!fl) return;
  fl._w ||= [];
  const fresh = keys.filter((k) => !fl._w.includes(k));
  fl._w.push(...fresh);
  drawWires(fl, fresh);
  if (!fl._ro) {
    let w = fl.offsetWidth,
      h = fl.offsetHeight;
    fl._ro = new ResizeObserver(() => {
      if (fl.offsetWidth !== w || fl.offsetHeight !== h) {
        w = fl.offsetWidth;
        h = fl.offsetHeight;
        drawWires(fl, []);
      }
    });
    fl._ro.observe(fl);
  }
}
function drawWires(fl, fresh) {
  let sv = $(".wires", fl);
  if (!sv) {
    fl.insertAdjacentHTML("beforeend", '<svg class="wires" aria-hidden="true"></svg>');
    sv = $(".wires", fl);
  }
  const o = fl.getBoundingClientRect(),
    at = (e) => {
      const q = e.getBoundingClientRect();
      return {
        x: q.left - o.left + q.width / 2,
        t: q.top - o.top,
        b: q.bottom - o.top,
        l: q.left - o.left,
        y: q.top - o.top + q.height / 2,
      };
    };
  const narrow = innerWidth <= 860;
  let i = 0;
  sv.innerHTML = fl._w
    .map((k) => {
      const f = $(`[data-f="${k}"]`, fl),
        t = $(`[data-t="${k}"]`, fl);
      if (!f || !t) return "";
      f.classList.add("lit", "c-" + k);
      t.classList.add("lit", "c-" + k);
      if (k === "n" && narrow) return "";
      const A = at(f),
        B = at(t);
      let d;
      if (k === "k" && !narrow) {
        const y = Math.max(A.b, B.b) + 26,
          y1 = A.b + 24,
          y2 = B.b + 24;
        d = `M${A.x} ${y1} C${A.x} ${y + 34} ${B.x} ${y + 34} ${B.x} ${y2 + 4}`;
      } else if (k === "k") {
        const y1 = A.b + 22;
        d = `M${A.x} ${y1} C${A.x} ${B.t - 14} ${B.x} ${y1 + 8} ${B.x} ${B.t - 7}`;
      } else if (k === "b" && narrow) {
        const g = o.width - 9,
          c2 = $('.ln[data-step="2"]', fl).getBoundingClientRect().top - o.top,
          y0 = A.b + 5,
          c1 = $('.ln[data-step="1"]', fl).getBoundingClientRect().top - o.top;
        d = `M${A.x} ${y0} C${A.x} ${c1 - 16} ${g} ${y0 + 6} ${g} ${c1 + 6} L${g} ${c2 - 34} C${g} ${c2 - 4} ${B.x} ${c2 - 30} ${B.x} ${B.t - 7}`;
      } else {
        const y0 = A.b + 5,
          y1 = B.t - 7,
          m = (y1 - y0) * 0.55;
        d = `M${A.x} ${y0} C${A.x} ${y0 + m} ${B.x} ${y1 - m} ${B.x} ${y1}`;
      }
      const isNew = fresh.includes(k) && !still,
        wait = isNew ? i++ * 0.9 : 0,
        n = f.tagName === "INPUT" ? f.value : f.textContent,
        up = k === "k" && !narrow,
        tip = up ? B.b + 27 : B.t - 6;
      return `<g class="w-${k}${isNew ? " new" : ""}" style="--d:${wait}s"><path class="ln0" d="${d}" pathLength="1"/><path class="tip" d="M${B.x - 7} ${tip + (up ? 9 : -9)} L${B.x} ${tip} L${B.x + 7} ${tip + (up ? 9 : -9)}"/>${isNew ? `<g class="fly"><circle r="15"/><text text-anchor="middle" y="6">${n}</text><animateMotion dur=".8s" begin="indefinite" fill="freeze" path="${d}"/></g>` : ""}</g>`;
    })
    .join("");
  if ($$(".w-k", fl).length && !$(".carry", fl))
    $('.ln[data-step="2"]', fl).insertAdjacentHTML("afterend", '<p class="carry">Your batches go into step 2</p>');
  $$("animateMotion", sv).forEach((m) => {
    const g = m.closest(".new"),
      w = parseFloat(g.style.getPropertyValue("--d"));
    setTimeout(() => {
      if (m.isConnected) {
        m.parentNode.classList.add("go");
        m.beginElement();
      }
    }, w * 1000);
  });
}
/* The diagram: what you know, the recipe, and the two steps under them. */
/* err: 'sub' used subscripts, 'flip' used the right two coefficients in the wrong places.
   bad: 'show' draws arrows from the wrong numbers someone used. 'plain' shows the same work with no arrows or labels. */
export function flow(p, blanks = [], upto = 2, bad) {
  const r = recipeOf(p.r),
    K = r.i[p.know],
    W = r.i[p.want],
    [ka, wb] = bad ? wrongNumbers(p) : [K[0], W[0]],
    k = p.n / ka,
    val = { a: ka, k, b: wb, ans: k * wb };
  const cl = bad === "show" && p.err === "sub" ? "subscript" : bad === "plain" ? "" : "coefficient";
  const box = (b, label, tag) =>
    blanks.includes(b)
      ? `<input class="num" data-v="${b}" ${tag} inputmode="numeric" autocomplete="off" aria-label="${label}">`
      : `<b class="n ${b === "ans" ? "want" : ""}" ${tag}>${val[b]}</b>`;
  const cell = (h, u = "") => `<span class="cell">${h}<small>${u}</small></span>`,
    food = !r.unit;
  return `<div class="flow${bad === "plain" ? " plain" : ""}"><div class="srcs"><div class="have"><small>${p.know < r.cut ? "You have" : "You want"}</small><strong><i data-f="n">${p.n}</i> ${r.unit}${K[1]}</strong></div>${recipe(p.r, p.know, p.want, bad === "show" && p.err)}</div>
    ${
      upto
        ? `<div class="work2"><div class="ln" data-step="1"><span class="lab"><b>Step 1</b>How many batches?</span><span class="eqn">${cell(`<b class="n" data-t="n">${p.n}</b>`, food ? K[1] : "mol " + K[1])} <em>÷</em> ${cell(box("a", `How many ${K[2] || K[1]} in one batch`, 'data-t="a"'), food ? "per batch" : cl)} <em>=</em> ${cell(box("k", "How many batches", 'data-f="k"'), k === 1 && !blanks.includes("k") ? "batch" : "batches")}</span></div>
    ${upto > 1 ? `<div class="ln" data-step="2"><span class="lab"><b>Step 2</b>How ${food ? "many" : "much"} ${W[2] || W[1]}?</span><span class="eqn">${cell(`<b class="n kk" data-t="k">${blanks.includes("k") ? "?" : k}</b>`, "batches")} <em>×</em> ${cell(box("b", `How many ${W[2] || W[1]} in one batch`, 'data-t="b"'), food ? "per batch" : cl)} <em>=</em> ${cell(box("ans", `How much ${W[2] || W[1]}`, 'data-f="ans"'), r.unit + W[1])}</span></div>` : ""}</div>`
        : ""
    }</div>`;
}
/* The picture: loose items, then sorted into batches, then what each batch makes. */
export function groups(p, stage) {
  const r = recipeOf(p.r),
    K = r.i[p.know],
    W = r.i[p.want],
    k = p.n / K[0];
  if (!stage) return `<div class="loose">${ART[K[3]].repeat(p.n)}</div>`;
  const a = `<span class="kn">${ART[K[3]].repeat(K[0])}</span>`,
    b = `<span class="wn">${stage > 1 ? ART[W[3]].repeat(W[0]) : "<b>?</b>"}</span>`;
  const kLeft = p.know < r.cut,
    wLeft = p.want < r.cut,
    link = kLeft === wLeft ? "<em>+</em>" : "<em>→</em>";
  const inner = kLeft === wLeft ? (p.know < p.want ? a + link + b : b + link + a) : kLeft ? a + link + b : b + link + a;
  return `<div class="gs" style="--w:${K[0] + W[0]}">${`<div class="g">${inner}</div>`.repeat(k)}</div>`;
}
/** The question, with the number they start from marked. */
export const question = (p) => {
  const [K, W] = both(p);
  if (!recipeOf(p.r).unit) return `You have <span class="qn">${p.n}</span> ${K[4]}. How many ${W[4]} can you make?`;
  return questionText(p).replace(/[\d.]+(?= mol)/, '<span class="qn">$&</span>');
};
