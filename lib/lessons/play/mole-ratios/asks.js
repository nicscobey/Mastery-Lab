// The questions this lesson asks: the two steps, naming parts, writing a ratio, and fixing someone's work.
// Practice tells the student what went wrong. The six end questions pass `send`, and the server checks them.
import { $, $$, still } from "../shell";
import { see } from "../kit";
import { both, recipeOf, subOf } from "../../mole-ratios/chem";
import { flow, groups, question, things, wire } from "./draw";
/* If a wrong number is one we recognize, say what it is. */
function slip(p, step, got) {
  const r = recipeOf(p.r),
    K = r.i[p.know],
    W = r.i[p.want],
    me = step === 1 ? K : W,
    other = step === 1 ? W : K,
    food = !r.unit,
    k = p.n / K[0],
    out = [],
    near = (x, y) => Math.abs(x - y) < 0.01;
  const c = "a" in got ? got.a : "b" in got ? got.b : step === 1 ? p.n / got.k : got.ans / k;
  if (near(c, me[0])) {
    if ("k" in got && near(got.k, p.n * me[0]) && me[0] > 1) out.push("You multiplied. Step 1 divides.");
    if ("ans" in got && near(got.ans, k / me[0]) && me[0] > 1) out.push("You divided. Step 2 multiplies.");
    return out.join(" ");
  }
  if (!food && near(c, subOf(me)))
    out.push(`The small <b>${subOf(me)}</b> in ${me[1]} is a <b>subscript</b>. It counts atoms, so it doesn't go here.`);
  if (near(c, other[0]))
    out.push(
      food
        ? `The ${other[0]} belongs to the ${other[1]}. Step ${step} uses the ${me[1]}.`
        : `<b>${other[0]}</b> is ${out.length ? "also " : ""}the coefficient of ${other[1]}. Step ${step} uses ${me[1]}.`,
    );
  if ("k" in got && near(got.k, p.n * me[0])) out.push("You multiplied. Step 1 divides.");
  if ("ans" in got && near(got.ans, k / me[0])) out.push("You divided. Step 2 multiplies.");
  return out.join(" ");
}
/* One solved problem as two lines of work. blanks: which numbers the student fills in. */
export function solve(host, api, p, o) {
  const r = recipeOf(p.r),
    K = r.i[p.know],
    W = r.i[p.want],
    k = p.n / K[0],
    ans = k * W[0],
    val = { a: K[0], k, b: W[0], ans };
  const hasPic = p.pic !== false;
  let step = o.blanks.some((b) => "ak".includes(b)) ? 1 : 2,
    tries = 0,
    clean = true,
    told = false;
  const uses = p.know < r.cut ? "uses" : "makes",
    does = p.want < r.cut ? "uses" : "makes",
    lead = o.arrows !== false;
  host.innerHTML = `<h2>${question(p)}</h2><form>${flow(p, o.blanks)}</form><div class="tell" aria-live="polite"></div><div class="row ctl2"><button class="b main" id="chk">Check</button><button class="b" id="shw">Show me</button></div><div class="pic3"></div>`;
  const P = $(".pic3", host),
    T = $(".tell", host),
    paint = (s) => {
      if (hasPic || s) P.innerHTML = p.n <= 24 && k % 1 === 0 ? groups(p, s) : "";
    };
  paint(step === 2 ? 1 : 0);
  const ins = (s) => $$(`[data-step="${s}"] input`, host);
  const open = () => {
    $$(".ln", host).forEach((l) => {
      const on = +l.dataset.step === step;
      l.classList.toggle("now", on);
      l.classList.toggle("wait", +l.dataset.step > step);
      $$("input", l).forEach((i) => (i.disabled = !on));
    });
    wire(host, step === 1 ? (lead ? ["n", "a"] : ["n"]) : lead ? ["k", "b"] : ["k"]);
    ins(step)[0]?.focus({ preventScroll: true });
    requestAnimationFrame(() => $(".ctl2", host)?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" }));
  };
  const co = (x) =>
    !r.unit ? "" : x[0] === 1 ? `${x[1]} has no coefficient written, so it's <b>1</b>. ` : `The coefficient of ${x[1]} is <b>${x[0]}</b>. `;
  const why = (s) =>
    s === 1
      ? `${co(K)}Each batch ${uses} <b>${K[0]} ${r.unit}${K[1]}</b>. You ${p.know < r.cut ? "have" : "want"} ${p.n}. So it's <b>${p.n} ÷ ${K[0]}</b>`
      : `${co(W)}Each batch ${does} <b>${W[0]} ${r.unit}${W[1]}</b>. There ${k === 1 ? "is 1 batch" : `are ${k} batches`}. So it's <b>${k} × ${W[0]}</b>`;
  const finish = () => {
    ins(step).forEach((i) => {
      i.value = val[i.dataset.v];
      i.classList.remove("bad");
      i.classList.add("good");
      i.disabled = true;
    });
    tries = 0;
    T.innerHTML = "";
    wire(host, step === 1 ? ["n", "a"] : ["k", "b"]);
    if (step === 1) {
      step = 2;
      $(".kk", host).textContent = k;
      paint(1);
      open();
      return false;
    }
    paint(2);
    $$(".ln", host).forEach((l) => l.classList.remove("now"));
    $(".ctl2", host).remove();
    T.innerHTML = `<p class="yes"><b>${things(r, K, p.n)}</b> ${p.know < r.cut ? (p.want < r.cut ? "needs" : r.unit ? "makes" : "make") : "needs"} <b>${things(r, W, ans)}</b>.</p>`;
    o.done(clean, told);
    return true;
  };
  const show = () => {
    clean = false;
    told = true;
    const s = step,
      t = why(s) + ` = ${s === 1 ? k : ans}.`;
    const end = finish();
    T.insertAdjacentHTML("afterbegin", `<p><b>Step ${s}:</b> ${t}</p>`);
    if (!end || !o.last) api.say(o.last ? "h3" : "h2");
    if (end) T.scrollIntoView({ block: "nearest" });
  };
  const check = (e) => {
    e?.preventDefault?.();
    const I = ins(step);
    if (!I.length) return;
    const empty = I.find((i) => isNaN(parseFloat(i.value.replace(",", "."))));
    if (empty) return empty.focus();
    const bad = I.filter((i) => {
      const ok = Math.abs(parseFloat(i.value.replace(",", ".")) - val[i.dataset.v]) < 0.01;
      i.classList.toggle("bad", !ok);
      i.classList.toggle("good", ok);
      return !ok;
    });
    if (!bad.length) {
      told = false;
      if (!finish()) api.say("goodstep");
      return;
    }
    clean = false;
    if (++tries > 1) return show();
    paint(step === 1 ? 1 : 2);
    const sl = slip(p, step, Object.fromEntries(I.map((i) => [i.dataset.v, parseFloat(i.value.replace(",", "."))])));
    T.innerHTML = `<p>${sl ? sl + "<br>" : ""}${why(step)}.</p>`;
    wire(host, step === 1 ? ["a"] : ["b"]);
    api.say("h1");
    bad[0].focus({ preventScroll: true });
    bad[0].select();
    $(".ctl2", host).scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  };
  $("form", host).onsubmit = check;
  $("#chk", host).onclick = check;
  $("#shw", host).onclick = show;
  $("form", host).insertAdjacentHTML("beforeend", "<button hidden></button>");
  if (step === 2) wire(host, ["n", "a"]);
  open();
}
/* Coefficient, subscript, and reactant or product, typed. */
export function nameParts(el, [f0, c, sub, sym, side], done, { help = false, send } = {}) {
  const want = [String(c), String(sub), side],
    T = `In ${f0}, the number in front, <b>${c}</b>, is the coefficient. The small, low number, <b>${sub}</b>, is the subscript. ${sym} comes ${side === "product" ? "after" : "before"} the arrow, so it's a <b>${side}</b>.`;
  el.insertAdjacentHTML(
    "beforeend",
    `<form class="np"><label>The coefficient is <input class="num" inputmode="numeric" autocomplete="off"></label><label>The subscript is <input class="num" inputmode="numeric" autocomplete="off"></label><label>${sym} is a <input class="num wd" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="reactant or product"></label><div class="row"><button class="b main">Check</button>${help ? '<button type="button" class="b" id="ns">Show me</button>' : ""}</div></form><div class="tell ntell" aria-live="polite"></div>`,
  );
  const f = $(".np", el),
    I = $$("input", f);
  let tries = 0;
  I[0].focus({ preventScroll: true });
  const good = (x, n) => (n < 2 ? x.value.trim() === want[n] : x.value.trim().toLowerCase().startsWith(side.slice(0, 4)));
  const end = (ok, r) => {
    I.forEach((x, n) => {
      const g = good(x, n);
      if (help) x.value = want[n];
      x.disabled = true;
      x.classList.toggle("good", g || !!help);
      x.classList.toggle("bad", !g && !help);
    });
    $(".row", f).style.display = "none";
    $(".ntell", el).innerHTML = ok ? "" : `<p>${T}</p>`;
    if (help) done(ok && !tries, !ok);
    else done(ok, r);
  };
  if (help) $("#ns").onclick = () => end(false);
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (I[0].disabled) return;
    const em = I.find((x) => !x.value.trim());
    if (em) return em.focus();
    const ok = I.every(good);
    if (send) {
      const r = await send({ coefficient: I[0].value, subscript: I[1].value, side: I[2].value });
      return r && end(r.right, r);
    }
    if (ok || !help || tries) return end(ok);
    tries++;
    I.forEach((x, n) => {
      x.classList.toggle("bad", !good(x, n));
      x.classList.toggle("good", good(x, n));
    });
    $(".ntell", el).innerHTML =
      `<p>${I[0].value.trim() === want[1] && I[1].value.trim() === want[0] ? "You have those two numbers switched. " : ""}${T}</p>`;
    I.find((x, n) => !good(x, n)).focus({ preventScroll: true });
    see($(".ntell", el));
  };
}
/* Write a mole ratio. With help on, a miss tells you which numbers to use. */
export function ratioAsk(el, key, i, j, done, { help = false, send } = {}) {
  const X = recipeOf(key).i[i],
    Y = recipeOf(key).i[j],
    part = (Z) =>
      `${Z[2][0].toUpperCase() + Z[2].slice(1)} has ${Z[0] === 1 ? "no coefficient written, so it counts as 1" : `a coefficient of ${Z[0]}`}.`,
    T = `${part(X)} ${part(Y)}`;
  el.insertAdjacentHTML(
    "beforeend",
    `<form class="ask rq"><span>${X[2]} to ${Y[2]} is</span><input class="num" aria-label="${X[2]}" inputmode="numeric" autocomplete="off"><span>to</span><input class="num" aria-label="${Y[2]}" inputmode="numeric" autocomplete="off"><button class="b main" style="font-size:16px">Check</button>${help ? '<button type="button" class="b" id="rs">Show me</button>' : ""}</form><div class="tell rtell" aria-live="polite"></div>`,
  );
  const f = $(".rq", el),
    I = $$("input", f);
  let tries = 0;
  I[0].focus({ preventScroll: true });
  const end = (ok, r) => {
    I.forEach((x, n) => {
      if (help) x.value = [X[0], Y[0]][n];
      x.disabled = true;
      x.classList.toggle("good", ok || !!help);
      x.classList.toggle("bad", !ok && !help);
    });
    $$("button", f).forEach((b) => {
      b.hidden = true;
      b.style.display = "none";
    });
    $(".rtell", el).innerHTML = ok ? "" : `<p>${T} So it's <b>${X[0]} to ${Y[0]}</b>.</p>`;
    if (help) done(ok && !tries, !ok);
    else done(ok, r);
  };
  if (help) $("#rs").onclick = () => end(false);
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (I[0].disabled) return;
    const v = I.map((x) => parseFloat(x.value));
    if (v.some(isNaN)) return I[v.findIndex(isNaN)].focus();
    const ok = v[0] > 0 && Math.abs(v[0] * Y[0] - v[1] * X[0]) < 0.001;
    if (send) {
      const r = await send({ first: I[0].value, second: I[1].value });
      return r && end(r.right, r);
    }
    if (ok || !help || tries) return end(ok);
    tries++;
    I.forEach((x) => x.classList.add("bad"));
    const sw = Math.abs(v[0] * X[0] - v[1] * Y[0]) < 0.001,
      sb = v[0] === subOf(X) && v[1] === subOf(Y);
    $(".rtell", el).innerHTML =
      `<p>${sb ? "Those are the <b>subscripts</b>. They count atoms. Use the coefficients. " : sw ? "Right numbers, but switched. Keep them in the order the question asks. " : ""}${T}</p>`;
    I[0].focus({ preventScroll: true });
    see($(".rtell", el));
  };
}
export const coefOf = (x) =>
  x[0] === 1 ? `${x[1]} has no coefficient written, so it counts as <b>1</b>` : `the coefficient of ${x[1]} is <b>${x[0]}</b>`;
export const tellFix = (p) => {
  const [K, W] = both(p);
  return `<p>${p.err === "flip" ? `${p.who} switched the two coefficients. Divide by the one you know, and multiply by the one you want` : `${p.who} used the subscripts. Use the coefficients`}: ${coefOf(K)}, and ${coefOf(W)}. So it's <b>${p.n} ÷ ${K[0]}</b>, then <b>× ${W[0]}</b>.</p>`;
};
export const wrongWork = (p) => {
  const [, W] = both(p);
  return `<h2>${p.who}'s answer is wrong. What should it be?</h2><p class="cap ctr qline"><b>The question:</b> ${question(p)}</p>${flow(p, [], 2, "plain")}<form class="ask fx"><span>It should be</span><input class="num" inputmode="decimal" autocomplete="off" aria-label="The right answer, in moles"><span>mol ${W[1]}</span></form>`;
};
export const rightWork = (el, p) => {
  const f = $(".fx", el);
  $(".flow", el).outerHTML = flow(p);
  $(".flow", el).before(f);
  wire(el, ["n", "a", "k", "b"]);
  $("#stage").scrollTop = 0;
  return f;
};
/* What to say about each mistake it recognizes. */
export const SAID = {
  mistake: "It looks like you used a <b>subscript</b>. Use the coefficients.",
  flip: "It looks like you <b>switched the two numbers</b>. Divide by the one you know.",
  steps: "It looks like you did only one of the two steps.",
};
