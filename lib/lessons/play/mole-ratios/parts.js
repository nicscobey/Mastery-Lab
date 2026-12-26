// The parts of the mole ratios lesson, in order, up to the six end questions (final.js).
// Teach first, then a solved example, then together, then alone.
import { $, $$, shell } from "../shell";
import { explainBox, go } from "../kit";
import { amount, guess, recipeOf, same, whyPrompt } from "../../mole-ratios/chem";
import { nameParts, ratioAsk, rightWork, SAID, solve, tellFix, wrongWork } from "./asks";
import { bca, joins, ratioLine, tableAsk } from "./bca";
import { ART, flow, groups, question, recipe, wire } from "./draw";

/* One kind of problem. Any miss or "Show me" brings a new one, one extra. Then it moves on, and the end screen names it. */
function rounds(el, api, { at, extra = 0, skill, show, ok, then }) {
  const on = (clean) => (api.back ? go(el, "Back to my results", () => api.results(clean ? skill : null)) : then());
  const run = () => {
    el.innerHTML = "";
    $("#stage").scrollTop = 0;
    api.save({ ...at, extra });
    show(extra, extra > 0, (clean, told) => {
      if (clean) {
        ok(extra);
        return on(true);
      }
      if (extra > 0) {
        api.say("mv");
        api.tricky(skill);
        return on(false);
      }
      if (!told) api.say("fx");
      extra++;
      api.save({ ...at, extra });
      go(el, "Try a new one", run);
    });
    if (extra > 0) holdShow(el);
  };
  run();
}
/* On the second problem, "Show me" comes back after one try. They've just seen one done. */
function holdShow(el) {
  const b = $("#shw,#ns,#rs", el);
  if (!b) return;
  b.hidden = true;
  const o = new MutationObserver(() => {
    if (!b.isConnected) return o.disconnect();
    if ($(".bad", el)) {
      b.hidden = false;
      o.disconnect();
    }
  });
  o.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
}
/* A set of problems, each with a spare set of numbers. */
function set(el, api, L, { at, step, skill, end } = {}) {
  let i = at?.i || 0,
    extra = at?.extra || 0;
  const next = () => {
    if (i >= L.length) return end();
    const q = L[i];
    rounds(el, api, {
      at: { step, i },
      extra,
      skill: q.skill || skill,
      show: (x, last, done) => {
        api.say(x ? "again" : q.in);
        solve(el, api, { ...q.p, n: x ? q.n2 : q.p.n }, { blanks: q.blanks, arrows: q.arrows, last, done });
      },
      ok: (x) => api.say(x ? "sok" : q.ok),
      then: () => {
        extra = 0;
        i++;
        if (i < L.length) {
          api.save({ step, i });
          go(el, "Next one", next);
        } else if (end) {
          api.save({ step: "after" });
          go(el, "Continue", end);
        } else api.next();
      },
    });
  };
  next();
}
export function kitchen(el, api) {
  const p = { r: "waffle", know: 1, want: 2, n: 12 };
  let made = 0;
  api.say("r1");
  el.innerHTML = `<p class="goal"><b>Your goal:</b> use a chemical equation to work out how much a reaction makes, or how much it needs.</p><h2>First, one batch of waffles</h2><div id="fl">${recipe("waffle")}</div><div id="x"></div>`;
  go(el, "Make some", () => {
    $(".next", el).remove();
    $(".goal", el).remove();
    api.say("r2");
    $("h2", el).innerHTML = question(p);
    $("#fl").innerHTML = flow(p, [], 0);
    const draw = () => {
      $("#x").innerHTML =
        `<div class="kit"><div><b>Eggs left: ${12 - made * 3}</b><div class="loose">${ART.egg.repeat(12 - made * 3) || '<p class="small">All used up</p>'}</div></div><div><b>Batches: ${made} &nbsp; Waffles: ${made * 2}</b><div class="gs" style="--w:5">${`<div class="g"><span class="kn">${ART.egg.repeat(3)}</span><em>→</em><span class="wn">${ART.waffle.repeat(2)}</span></div>`.repeat(made)}</div></div></div>${made < 4 ? '<button class="b main" id="mk">Make a batch</button>' : ""}`;
      if (made < 4) {
        $("#mk").onclick = () => {
          made++;
          draw();
          if (made === 1) api.say("r2b");
          if (made === 4) {
            api.say("r3");
            $("#fl").innerHTML = flow(p, [], 1);
            wire(el, ["n", "a"]);
            go(el, "Then what?", () => {
              $(".next", el).remove();
              $("#fl").innerHTML = flow(p, [], 2);
              const F = $(".flow", el);
              F._w = ["n", "a"];
              wire(el, ["k", "b"]);
              api.say("r4");
              go(el, "Try a smaller one", () => six());
            });
          }
        };
        if (made) $("#mk").focus({ preventScroll: true });
      }
    };
    draw();
  });
  const six = (at) =>
    set(el, api, [{ p: { r: "waffle", know: 1, want: 2, n: 6 }, n2: 9, in: "r5", ok: "r6", blanks: ["k", "ans"] }], {
      at,
      step: "six",
      skill: "kitchen",
    });
  if (api.at?.step === "six") six(api.at);
}
export function equation(el, api) {
  const two = (cls) =>
    `<div class="map ${cls}">${recipe("waffle")}<div class="down"><span>↓</span><span>↓</span><span>↓</span></div>${recipe("nh3")}</div>`;
  api.say("e1");
  const sides = '<div class="sides"><b>Reactants</b><b>Product</b></div>';
  const base = () => {
    el.innerHTML = `<h2>A chemical equation is a recipe</h2>${two("")}${sides}<div id="x"></div>`;
  };
  base();
  let quick = false;
  const beat = (label, id) =>
    go(el, label, () => {
      ($(".duo", el) || $(".next", el)).outerHTML = "";
      api.save({ step: id });
      BEATS[id]();
    });
  const term = (w, d) => {
    $("#x").innerHTML = `<p class="cap"><b class="tm">${w}</b> ${d}</p>`;
  };
  const BEATS = {
    start() {
      term("Reactants", 'are what you start with. <b class="tm">Products</b> are what you make.');
      beat("What do the numbers mean?", "coef");
      $(".next", el).insertAdjacentHTML(
        "beforebegin",
        '<div class="duo"><button class="b skip">I already know coefficients and subscripts</button></div>',
      );
      $(".duo", el).append($(".next", el));
      $(".skip", el).onclick = () => {
        api.save({ step: "know" });
        BEATS.know();
      };
    },
    know() {
      api.say("ek");
      el.innerHTML = `<h2>Show me: name the parts of 3H₂</h2>${recipe("nh3")}`;
      nameParts(el, ["3H₂", 3, 2, "H₂", "reactant"], (ok) => {
        quick = ok;
        api.say(ok ? "sok" : "ekno");
        if (!ok) el.append($(".ntell", el));
        go(el, ok ? "Keep going" : "Show me what they mean", () => {
          if (ok) {
            api.save({ step: "balance2" });
            return BEATS.balance2();
          }
          base();
          api.save({ step: "coef" });
          BEATS.coef();
        });
      });
    },
    balance2() {
      quick = true;
      BEATS.balance();
    },
    coef() {
      api.say("e2");
      $(".map", el).classList.add("big1");
      term("Coefficient:", "the number in front. It tells you how many there are in one batch. No coefficient means 1.");
      beat("And the small numbers?", "sub");
    },
    sub() {
      api.say("e3");
      $(".map", el).className = "map small1";
      term(
        "Subscript:",
        "the small, low number. It tells you how many atoms are in one molecule. NH₃ has 1 nitrogen atom and 3 hydrogen atoms.",
      );
      beat("Which one do I use?", "balance");
    },
    balance() {
      api.say("eb");
      el.innerHTML = `<h2>The equation has to be balanced first</h2>${recipe("nh3")}<table class="atoms"><thead><tr><th>Atoms</th><th>In the reactants</th><th>In the product</th></tr></thead><tbody><tr><td>Nitrogen</td><td>1 × 2 = <b>2</b></td><td>2 × 1 = <b>2</b></td></tr><tr><td>Hydrogen</td><td>3 × 2 = <b>6</b></td><td>2 × 3 = <b>6</b></td></tr></tbody></table><p class="cap" style="text-align:center"><b class="tm">Balanced:</b> the same number of each atom on both sides. Coefficient × subscript gives you the atoms.</p>`;
      if (quick) beat("What about moles?", "mole");
      else beat("Let me name the parts", "parts");
    },
    parts(at) {
      const Q = [
        ["nh3", "2NH₃", 2, 3, "NH₃", "product"],
        ["nh3", "3H₂", 3, 2, "H₂", "reactant"],
      ];
      rounds(el, api, {
        at: { step: "parts" },
        extra: at?.extra,
        skill: "parts",
        ok: (x) => api.say(x ? "sok" : "evok"),
        then: () => beat("What about moles?", "mole"),
        show: (x, last, done) => {
          api.say(x ? "again" : "ev");
          el.innerHTML = `<h2>Name the parts of ${Q[x][1]}</h2>${recipe(Q[x][0])}`;
          nameParts(
            el,
            Q[x].slice(1),
            (clean, told) => {
              if (told && !last) api.say("h2");
              done(clean, told);
            },
            { help: true },
          );
        },
      });
    },
    mole() {
      api.say("e6");
      el.innerHTML = `<h2>A mole is a counting word, like a dozen</h2><div class="cnt"><div><strong>1 dozen</strong><span>12 of something</span></div><div><strong>1 mole</strong><span>6.02 × 10²³ of something</span><span>called Avogadro's number</span></div></div>${recipe("nh3")}<p class="cap" style="text-align:center">1 mol nitrogen + 3 mol hydrogen makes 2 mol ammonia. <b>"Mol" is short for mole.</b></p><p class="cap ctr"><b class="tm">Moles, not grams.</b> The equation counts molecules. It doesn't weigh them. A mole of N₂ is 28 g, and a mole of H₂ is only 2 g.</p>`;
      beat("How do I compare them?", "ratio");
    },
    ratio() {
      api.say("e7");
      el.innerHTML = `<h2>A mole ratio compares two coefficients</h2>${recipe("nh3", 1, 2)}<p class="rt"><b class="lit c-a">3</b> to <b class="lit c-b">2</b><small>hydrogen to ammonia</small></p>`;
      beat("Let me write one", "write");
    },
    write(at) {
      const Q = [
        ["nh3", 0, 1],
        ["h2o", 0, 1],
      ];
      rounds(el, api, {
        at: { step: "write" },
        extra: at?.extra,
        skill: "ratio",
        ok: (x) => api.say(x ? "sok" : "e9"),
        then: () => api.next("Watch one get solved"),
        show: (x, last, done) => {
          const [k, a, b] = Q[x];
          api.say(x ? "again" : "e8");
          el.innerHTML = `<h2>What's the mole ratio of ${recipeOf(k).i[a][2]} to ${recipeOf(k).i[b][2]}?</h2>${recipe(k)}`;
          ratioAsk(
            el,
            k,
            a,
            b,
            (clean, told) => {
              if (told && !last) api.say("h2");
              done(clean, told);
            },
            { help: true },
          );
        },
      });
    },
  };
  const at = api.at?.step || "start";
  if (at === "sub") $(".map", el).classList.add("big1");
  (BEATS[at] || BEATS.mole)(api.at);
}
/* Notes: fill in a half-finished page from memory, by hand, then check it. */
const NOTE = { r: "nh3", know: 1, want: 2, n: 12 };
function paper(full) {
  let c = 0;
  const f = (x) => (full ? `<mark>${x}</mark>` : `<u><sup>${++c}</sup></u>`),
    fl = flow(NOTE).replace(/<b class="n[^>]*>[^<]*<\/b>/g, (m) =>
      full ? m : m.replace(/>[^<]*</, "><").replace('class="n', 'class="hole n'),
    );
  return `<div class="paper"><h3>Mole ratios and stoichiometry</h3><p><b>Reading the equation.</b> I start with the ${f("reactants")} and make the ${f("products")}. In 2NH₃, the 2 is the ${f("coefficient")} and the 3 is a ${f("subscript")}. No coefficient means ${f("1")}. In a ${f("balanced")} equation, both sides have the same atoms.</p><p><b>Moles.</b> One ${f("mole")} is 6.02 × 10²³ of something. A <b>mole ratio</b> compares two ${f("coefficients")}. Hydrogen to ammonia is ${f("3")} to ${f("2")}.</p><p><b>Two steps.</b> ${f("Divide")} the moles I know by the coefficient. That's my ${f("batches")}. Then ${f("multiply")} by the coefficient of what I ${f("want")}.</p><p><b>Example:</b> I have 12 mol of hydrogen and excess nitrogen. How much ammonia can I make?</p>${fl}<p><b>On one line.</b> The one I ${f("want")} goes on top: 12 × ${full ? "<mark>2</mark>/<mark>3</mark>" : `${f()} / ${f()}`} = 8 mol.</p><p><b>BCA table.</b> B is ${f("before")}, C is ${f("change")}, A is ${f("after")}. Reactants go ${f("down")}, and products go ${f("up")}. In excess, write ${f("XS")}.</p>${bca(NOTE, { blank: !full })}<p><b>What I want to remember, or ask about:</b> ${full ? "<i>your own words</i>" : ""}</p>${full ? "" : '<p class="rule"></p>'}</div>`;
}
export function notes(el, api) {
  const old = api.at?.typed;
  api.say("n1");
  el.innerHTML = `<h2>Make your notes</h2><p class="cap" style="margin:0">Fill in the blanks from memory. Use the printed page, or number your own paper 1 to ${$$("mark", Object.assign(document.createElement("div"), { innerHTML: paper(true) })).length} and write the missing words. Then copy the example, and draw the arrows.</p><button class="b ty">Type them here instead</button>${paper(false)}`;
  const holes = () => $$(".paper u, .paper .hole", el);
  const typing = (vals) => {
    $(".ty", el)?.remove();
    $(".cap", el).textContent = "Fill in the blanks from memory. Leave one empty if you don't remember it.";
    holes().forEach((h, n) => {
      const w = h.tagName === "U",
        sup = w ? h.innerHTML : "";
      h.outerHTML = `<span class="tw">${sup}<input class="ti${w ? "" : " num"}" data-n="${n}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Blank ${n + 1}"></span>`;
    });
    const I = $$(".ti", el),
      keep = () => api.save({ typed: I.map((i) => i.value) });
    I.forEach((i, n) => {
      i.value = vals?.[n] || "";
      i.oninput = keep;
    });
    if (!vals) {
      keep();
      I[0].focus({ preventScroll: true });
    }
  };
  $(".ty", el).onclick = () => typing();
  const got = () => $$(".ti", el).map((i) => i.value.trim());
  const ok = (v, w) => {
    if (/\d|^XS$|^\?$/.test(w)) return same(v, w) || same("−" + v, w);
    const x = v.toLowerCase(),
      n = Math.min(4, Math.max(3, x.length));
    return x.slice(0, 4) === w.toLowerCase().slice(0, n) || (w === "multiply" && x === "times") || (w === "products" && /nh|ammon/.test(x));
  };
  go(el, "Check my notes", () => {
    const mine = got();
    api.say(mine.length ? "n3" : "n2");
    api.save({});
    $(".next", el).remove();
    $(".ty", el)?.remove();
    $(".paper", el).outerHTML = paper(true);
    const K = $$(".paper mark, .paper .flow b.n, .paper .bca b.v", el);
    let right = 0;
    mine.forEach((v, n) => {
      if (ok(v, K[n].textContent) && v) {
        right++;
        K[n].classList.add("mok");
      } else {
        K[n].classList.add("mno");
        if (v) {
          const w = document.createElement("small");
          w.className = "you";
          w.textContent = v;
          K[n].before(w);
        }
      }
    });
    wire($(".paper", el), ["n", "a", "k", "b"]);
    $(".cap", el).textContent = mine.length
      ? `You remembered ${right} of ${mine.length}. Green ones are yours. Read the yellow ones again.`
      : "Fix anything that's different, or that you left blank.";
    api.next("My notes are ready");
    $("#stage").scrollTop = 0;
  });
  if (old) typing(old);
  else api.save({});
  $("#stage").scrollTop = 0;
}
export function watch(el, api) {
  const p = { r: "nh3", know: 1, want: 2, n: 12 };
  let s = api.at?.s || 0;
  const L = ["Step 1", "Step 2", "See a mistake to avoid"],
    draw = () => {
      api.save({ s });
      if (s === 4) return sam(el, api);
      api.say("w" + (s + 1));
      el.innerHTML = `<h2>${question(p)}</h2>${flow(p, [], Math.min(s, 2))}${s ? "" : '<p class="cap" style="text-align:center"><b class="know">Blue</b> is what I know. <b class="want">Green</b> is what I want.</p><p class="cap ctr"><b class="tm">Stoichiometry:</b> using a balanced equation to work out amounts.<br><b class="tm">Excess:</b> there\'s more than enough nitrogen, so it won\'t run out.</p>'}<div class="pic3">${groups(p, Math.min(s, 2))}</div>`;
      if (s) {
        $(".flow", el)._w = s === 1 ? [] : s === 2 ? ["n", "a"] : ["n", "a", "k", "b"];
        wire(el, s === 1 ? ["n", "a"] : ["k", "b"]);
      }
      if (s === 2)
        $(".pic3", el).insertAdjacentHTML(
          "beforebegin",
          '<p class="yes">12 eggs made 8 waffles. 12 mol of hydrogen makes 8 mol of ammonia.</p>',
        );
      go(el, L[s], () => {
        s = s === 2 ? 4 : s + 1;
        draw();
      });
    };
  draw();
}
export const together = (el, api) =>
  set(
    el,
    api,
    [
      { p: { r: "nh3", know: 1, want: 2, n: 9 }, n2: 6, in: "t2", ok: "t2ok", blanks: ["k", "ans"] },
      { p: { r: "nh3", know: 2, want: 1, n: 8 }, n2: 10, in: "t3", ok: "t3ok", blanks: ["k", "ans"], skill: "back" },
    ],
    { at: api.at, skill: "steps" },
  );
export const turn = (el, api) => {
  const a = api.at?.step;
  if (a === "flip") return flipped(el, api);
  if (a === "after" || a === "fix" || a === "say") return fixIt(el, api, api.at);
  const L = [
    { p: { r: "h2o", know: 2, want: 1, n: 9 }, n2: 5, in: "y2", ok: "y2ok", skill: "half" },
    { p: { r: "grill", know: 1, want: 2, n: 10 }, n2: 15, in: "y3", ok: "y3ok", skill: "table" },
  ];
  let i = api.at?.i || 0,
    extra = api.at?.extra || 0;
  const next = () => {
    const q = L[i];
    rounds(el, api, {
      at: { i },
      extra,
      skill: q.skill,
      show: (x, last, done) => {
        api.say(x ? "again" : q.in);
        tableAsk(el, api, x ? { ...q.p, n: q.n2 } : q.p, { last, done });
      },
      ok: (x) => api.say(x ? "sok" : q.ok),
      then: () => {
        extra = 0;
        i++;
        api.save(i < L.length ? { i } : { step: "after" });
        go(el, i < L.length ? "Next one" : "Continue", i < L.length ? next : () => fixIt(el, api));
      },
    });
  };
  next();
};
/* ---------- A common mistake: shown and explained, then fixed and explained by the student ---------- */
/* The two mistakes, each shown once with arrows and the reason. */
function sam(el, api) {
  api.say("m1");
  $("#stage").scrollTop = 0;
  el.innerHTML = `<h2>A common mistake: using the subscripts</h2>${flow({ ...NOTE, err: "sub" }, [], 2, "show")}<p class="cap ctr">Sam got <b>18</b>, not 8. Sam's 2 and 3 are <b class="tm">subscripts</b>. They count the atoms inside one molecule. The <b class="tm">coefficients</b> tell you how many moles go together.</p>`;
  wire(el, ["n", "a", "k", "b"]);
  if (api.back) go(el, "Now let me fix one", () => shell.go(6, { step: "fix" }));
  else api.next("Do some together");
  $("#stage").scrollTop = 0;
}
function flipped(el, api) {
  api.say("m2");
  api.save({ step: "flip" });
  el.innerHTML = `<h2>Another mistake: switching the two numbers</h2>${flow({ r: "h2o", know: 0, want: 1, n: 8, err: "flip" }, [], 2, "show")}<p class="cap ctr">Ana got <b>16</b>, but it's <b>8 ÷ 2 = 4</b>, then <b>4 × 1 = 4</b>. Divide by the one you <b class="know">know</b>, because each batch uses 2 mol of H₂. Then multiply by the one you <b class="want">want</b>. In the fraction, the one you want goes on top.</p>`;
  wire(el, ["n", "a", "k", "b"]);
  if (api.back) go(el, "Now let me fix one", () => shell.go(6, { step: "fix", kind: "flip" }));
  else api.next("Six questions, on my own");
  $("#stage").scrollTop = 0;
}
function fixIt(el, api, at) {
  const kind = at?.kind || "sub",
    Q =
      kind === "flip"
        ? [
            { r: "grill", know: 1, want: 3, n: 20, who: "Mia", err: "flip" },
            { r: "nh3", know: 2, want: 1, n: 12, who: "Zoe", err: "flip" },
          ]
        : [
            { r: "nh3", know: 0, want: 2, n: 6, who: "Max", err: "sub" },
            { r: "grill", know: 1, want: 2, n: 20, who: "Leo", err: "sub" },
          ];
  const say = (x) => {
    const p = Q[x];
    api.save({ step: "say", extra: x });
    $("#stage").scrollTop = 0;
    el.innerHTML = '<div class="wy"></div>';
    api.say("m4");
    explainBox($(".wy", el), {
      why: whyPrompt(p),
      picture: recipe(p.r, p.know, p.want),
      draft: api.at?.step === "say" ? api.at : null,
      put: (d) => api.save({ step: "say", extra: x, ...d }),
      done: () => {
        api.say("m5");
        go(el, "Continue", () => {
          $("#stage").scrollTop = 0;
          flipped(el, api);
        });
      },
    });
  };
  if (at?.step === "say") return say(at.extra || 0);
  let x0 = 0;
  rounds(el, api, {
    at: { step: "fix", kind },
    extra: at?.extra,
    skill: kind === "flip" ? "flip" : "mistake",
    ok: () => api.say("sok"),
    then: () => {
      api.save({ step: "say", extra: x0 });
      go(el, `Now say why`, () => say(x0));
    },
    show: (x, last, done) => {
      const p = Q[x];
      x0 = x;
      let tries = 0;
      api.say(x ? "again" : "m3");
      el.innerHTML = wrongWork(p);
      $(".fx", el).insertAdjacentHTML(
        "afterend",
        '<div class="tell" aria-live="polite"></div><div class="row ctl2"><button class="b main" id="chk">Check</button><button class="b" id="shw">Show me</button></div>',
      );
      const i = $(".fx input", el),
        T = $(".tell", el),
        tell = tellFix(p);
      i.focus({ preventScroll: true });
      const end = (told) => {
        i.value = amount(p);
        i.disabled = true;
        i.classList.remove("bad");
        i.classList.add("good");
        $(".ctl2", el).remove();
        T.innerHTML = told ? tell : "";
        rightWork(el, p);
        if (told && !last) api.say("h2");
        done(!told && !tries, told);
      };
      const chk = (e) => {
        e.preventDefault();
        const v = parseFloat(i.value.replace(",", "."));
        if (isNaN(v)) return i.focus();
        if (Math.abs(v - amount(p)) < 0.01) return end(false);
        if (++tries > 1) return end(true);
        i.classList.add("bad");
        const g = guess(p, v);
        T.innerHTML = g.length === 1 ? tell.replace("<p>", `<p>${SAID[g[0]]}<br>`) : tell;
        api.say("m3h");
        i.select();
        $(".ctl2", el).scrollIntoView({ block: "nearest" });
      };
      $(".fx", el).onsubmit = chk;
      $("#chk").onclick = chk;
      $("#shw").onclick = () => end(true);
    },
  });
}
const FRAC = `<div class="calc one"><span><b class="lit c-n">12</b> <s>mol H₂</s></span><span>×</span><span class="fr"><span><b class="lit c-b">2</b> mol NH₃</span><span><b class="lit c-a">3</b> <s>mol H₂</s></span></span><span>=</span><span class="want">8 mol NH₃</span></div>`;
function oneLine(el, api) {
  api.say("yf");
  api.save({ step: "line" });
  const p = { r: "nh3", know: 1, want: 2, n: 12 };
  el.innerHTML = `<h2>The same two steps, on one line</h2><div class="join">${flow(p).replace(/<div class="srcs">[\s\S]*?(?=<div class="work2">)/, "")}<p class="cap" style="text-align:center">Class notes often write it like this. Each color is the same number in both places.</p>${FRAC}</div><p class="cap" style="text-align:center">The fraction is the mole ratio, used as a <b class="tm">conversion factor</b>. The units mol H₂ cancel, so you're left with mol NH₃.</p>`;
  $$('[data-t="n"]', el).forEach((x) => x.classList.add("lit", "c-n"));
  $('[data-t="a"]', el).classList.add("lit", "c-a");
  $('[data-t="b"]', el).classList.add("lit", "c-b");
  wire(el, ["k"]);
}
/* The part that teaches it: the one-line calculation first, then one row at a time, then one together. */
export function table(el, api) {
  const p = NOTE,
    H = "<h2>The same problem in a BCA table</h2>";
  const beat = (label, id) => go(el, label, () => T[id]());
  const page = (id, say, body) => {
    api.say(say);
    api.save({ step: id });
    el.innerHTML = body;
    $("#stage").scrollTop = 0;
  };
  const T = {
    line() {
      oneLine(el, api);
      beat("Put it in a table", "b");
      $("#stage").scrollTop = 0;
    },
    b() {
      page(
        "b",
        "b1",
        `${H}${bca(p, { upto: 1, hot: "B" })}<p class="cap ctr"><b class="tm">B, before:</b> 12 mol of hydrogen. The nitrogen is in excess, so write <b>XS</b>. No ammonia has been made, so <b>0</b>.</p>`,
      );
      beat("What changes?", "c");
    },
    c() {
      page(
        "c",
        "b2",
        `${H}<div class="jn">${bca(p, { upto: 2, hot: "C" })}${ratioLine(p)}</div><p class="cap ctr"><b class="tm">C, change:</b> reactants go down <b>(−)</b>, products go up <b>(+)</b>. Multiply what you <b class="know">know</b> by the mole ratio, with what you <b class="want">want</b> on top.</p>`,
      );
      joins($(".jn", el), [
        ["[data-c=C1]", "[data-k=n]", "n"],
        ["[data-k=out]", "[data-c=C2]", "b"],
      ]);
      beat("What's left after?", "a");
    },
    a() {
      page(
        "a",
        "b3",
        `${H}${bca(p, { hot: "A" })}<p class="cap ctr"><b class="tm">A, after:</b> add down each column. 12 − 12 = <b>0</b>, and 0 + 8 = <b>8 mol of ammonia</b>. That's the answer. The nitrogen was in excess, so it stays XS.</p>`,
      );
      beat("Fill one in together", "fill");
    },
    fill(at) {
      rounds(el, api, {
        at: { step: "fill" },
        extra: at?.extra,
        skill: "table",
        ok: (x) => api.say(x ? "sok" : "btok"),
        then: () => api.next("Make my notes"),
        show: (x, last, done) => {
          api.say(x ? "again" : "bt");
          tableAsk(el, api, { r: "nh3", know: 0, want: 2, n: x ? 4 : 5 }, { last, done, lines: x ? {} : { C: "bc", A: "ba" } });
        },
      });
    },
  };
  (T[api.at?.step] || T.line)(api.at);
}
