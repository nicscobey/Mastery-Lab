// One widget for each way of answering, and the table that counts atoms.
import { $, $$ } from "../shell";
import { checkCoefficients, coefficientText as co, parseEquation } from "../../equations";
import { T } from "./chem-text";
import { mol } from "./pictures";

/* ---------- Widgets: one per way of answering ----------
   Each returns check(), which gives { ok, msg, empty, over }. `over` means there's only one choice left, so the step is
   shown. `instant` widgets answer on tap. The three the end questions use also have read(): what was put, for the
   server to check, or { empty } with what's still missing. */
const numIn = (label, n) => `<input class="num" data-n="${n}" inputmode="numeric" autocomplete="off" maxlength="3" aria-label="${label}">`,
  val = (x) => (/^\s*\d+\s*$/.test(x.value) ? +x.value : NaN);

/* Element, reactants, products, and whether they match. hi: the row to point at. */
export function countTable(L, v, units, hi) {
  const E = parseEquation(L, units),
    cell = (u, s) => {
      const p = E.parts(u, v, s);
      return p.some(isNaN) ? "?" : p.length > 1 ? `${p.join(" + ")} = <b>${E.total(u, v, s)}</b>` : `<b>${p[0]}</b>`;
    };
  return `<table class="ct"><tr><th scope="col">${units?.length ? "Piece" : "Element"}</th><th scope="col">Reactants</th><th scope="col">Products</th><th scope="col"><span class="sr">Match?</span></th></tr>${E.pieces
    .map((u) => {
      const a = E.total(u, v, 0),
        b = E.total(u, v, 1),
        q = isNaN(a + b);
      return `<tr class="${q ? "" : a === b ? "eqy" : "eqn0"} ${u === hi ? "hi" : ""}"><th scope="row">${T(`{${u}}`)}</th><td>${cell(u, 0)}</td><td>${cell(u, 1)}</td><td class="mk">${q ? "" : a === b ? "✓" : "≠"}</td></tr>`;
    })
    .join("")}</table>`;
}
/** How typed coefficients compare with the right ones. */
function compare(E, given, answer) {
  const r = checkCoefficients(E, given, answer);
  return r.ok ? r : { msg: r.message, only: r.reducible };
}
/** What's in the boxes, as typed, or what to say about the first one that isn't ready. */
function readBoxes(boxes, ready, say) {
  const k = boxes.findIndex((x) => !ready(val(x)));
  if (k < 0) return { values: boxes.map((x) => x.value) };
  boxes[k].focus();
  return { empty: say };
}

export const W = {
  /* Tap one answer. miss: a reason for each wrong one. */
  pick(el, s, o) {
    let last;
    el.innerHTML = s.opts.map((x, n) => `<button type="button" class="b opt" data-n="${n}">${T(x)}</button>`).join("");
    $$(".opt", el).forEach((b) => {
      b.onclick = () => {
        last = +b.dataset.n;
        o.submit();
      };
    });
    return {
      instant: 1,
      read: () => ({ choice: last }),
      check: () => ({ ok: last === s.a, msg: s.miss?.[last], over: s.opts.length < 3 }),
      after: () => {
        const b = $(`[data-n="${last}"]`, el);
        b.classList.add("no");
        b.disabled = true;
      },
    };
  },
  /* Tap every part that fits. toks: a string is fixed, [text, right?] can be tapped. cross draws a line through what's picked. */
  tap(el, s) {
    el.classList.toggle("cross", !!s.cross);
    el.innerHTML = s.toks
      .map((t, n) =>
        typeof t === "string"
          ? `<span class="fx">${T(t)}</span>`
          : `<button type="button" class="tok" data-n="${n}" aria-pressed="false">${T(t[0])}</button>`,
      )
      .join("");
    const B = $$(".tok", el),
      on = (b) => b.getAttribute("aria-pressed") === "true";
    B.forEach((b) => {
      b.onclick = () => {
        b.classList.remove("bad");
        b.setAttribute("aria-pressed", !on(b));
      };
    });
    return {
      check() {
        const picked = B.filter(on);
        if (!picked.length && !s.none) return { empty: "Tap a part of it first. Then press Check." };
        const extra = picked.filter((b) => !s.toks[b.dataset.n][1]),
          left = B.filter((b) => !on(b) && s.toks[b.dataset.n][1]);
        if (!extra.length && !left.length) return { ok: 1 };
        this.x = extra;
        return {
          msg: extra.length ? s.toks[extra[0].dataset.n][2] || s.extra || "" : s.few || "Good so far, but there's at least one more.",
        };
      },
      after() {
        this.x?.forEach((b) => {
          b.classList.add("bad");
          b.setAttribute("aria-pressed", false);
        });
      },
    };
  },
  /* Type every coefficient. L: "Al + Cl2 -> AlCl3". units: polyatomic ions counted as one piece. */
  bal(el, s, o) {
    const E = parseEquation(s.L, s.units),
      { left: l, right: r } = E,
      tally = !o.quiz && s.tally !== false;
    const side = (L0, off) =>
      L0.map(
        (f, k) => `${k ? '<span class="pl0">+</span>' : ""}<span class="cof">${numIn("Coefficient of " + f, off + k)}${T(`{${f}}`)}</span>`,
      ).join("");
    el.innerHTML = `<div class="balq">${side(l, 0)}<span class="arr">→</span>${side(r, l.length)}</div>${tally ? '<div class="tl"></div>' : ""}<p class="small ctr">Type 1 if there's just one. On paper, you leave the 1 out.</p>`;
    const I = $$(".num", el),
      paint = () => {
        if (tally) $(".tl", el).innerHTML = countTable(s.L, I.map(val), s.units);
      };
    I.forEach((x) => {
      x.oninput = paint;
    });
    paint();
    setTimeout(() => innerWidth > 860 && I[0]?.focus({ preventScroll: true }));
    const read = () => readBoxes(I, (n) => n > 0, "Every box needs a number. Type 1 if there's just one.");
    return {
      inputs: I,
      read,
      check() {
        const { empty } = read();
        return empty ? { empty } : compare(E, I.map(val), s.a);
      },
    };
  },
  /* The same, with + and − buttons and a picture of every molecule. */
  pics(el, s) {
    const E = parseEquation(s.L),
      { left: l, right: r } = E,
      F = E.formulas,
      v = F.map(() => 1);
    const box = (f, k) =>
      `<div class="pbox"><b class="pf"></b><div class="ms"></div><div class="stepper"><button type="button" data-k="${k}" data-d="-1" aria-label="Fewer ${f}">−</button><output></output><button type="button" data-k="${k}" data-d="1" aria-label="More ${f}">+</button></div></div>`;
    el.innerHTML = `<div class="pics">${l.map(box).join('<span class="pl0">+</span>')}<span class="arr">→</span>${r.map((f, k) => box(f, l.length + k)).join('<span class="pl0">+</span>')}</div><div class="tl"></div>`;
    const paint = () => {
      $$("output", el).forEach((x, k) => {
        x.textContent = v[k];
      });
      $$(".pf", el).forEach((x, k) => {
        x.innerHTML = T(`{${co(v[k])}${F[k]}}`);
      });
      $$(".ms", el).forEach((x, k) => {
        x.innerHTML = mol(F[k]).repeat(v[k]);
      });
      $(".tl", el).innerHTML = countTable(s.L, v);
    };
    $$("[data-d]", el).forEach((b) => {
      b.onclick = () => {
        const k = +b.dataset.k;
        v[k] = Math.min(6, Math.max(1, v[k] + +b.dataset.d));
        paint();
      };
    });
    paint();
    return { check: () => compare(E, v, s.a) };
  },
  /* The check table from class: count each element on both sides. els: [name, left, right]. */
  table(el, s) {
    el.innerHTML = `<table class="ct ask"><tr><th scope="col">Element</th><th scope="col">Reactants</th><th scope="col">Products</th></tr>${s.els.map(([e], n) => `<tr><th scope="row">${T(`{${e}}`)}</th><td>${numIn(e + " in the reactants", 2 * n)}</td><td>${numIn(e + " in the products", 2 * n + 1)}</td></tr>`).join("")}</table>`;
    const I = $$(".num", el),
      A = s.els.flatMap((x) => [x[1], x[2]]);
    setTimeout(() => innerWidth > 860 && I[0]?.focus({ preventScroll: true }));
    return {
      inputs: I,
      check() {
        const { empty } = readBoxes(I, (n) => !isNaN(n), "Every box needs a number.");
        if (empty) return { empty };
        const v = I.map(val);
        I.forEach((x, n) => {
          x.classList.toggle("bad", v[n] !== A[n]);
          x.classList.toggle("good", v[n] === A[n]);
        });
        const n = v.findIndex((x, k) => x !== A[k]);
        return n < 0 ? { ok: 1 } : { msg: `Look at {${s.els[n >> 1][0]}} in the ${n % 2 ? "products" : "reactants"} again.` };
      },
    };
  },
  /* Numbers typed into a line. html has #0, #1 … where the boxes go. miss(v) can name the mistake. */
  fill(el, s) {
    el.innerHTML = `<div class="filq">${T(s.html).replace(/#(\d)/g, (_, n) => numIn(s.labels?.[n] || "Number " + (+n + 1), n))}</div>`;
    const I = $$(".num", el);
    setTimeout(() => innerWidth > 860 && I[0]?.focus({ preventScroll: true }));
    const need = I.length > 1 ? "Every box needs a number. Type 1 if there's just one." : "Type a number first.";
    const read = () => readBoxes(I, (n) => !isNaN(n), need);
    return {
      inputs: I,
      read,
      check() {
        const { empty } = read();
        if (empty) return { empty };
        const v = I.map(val);
        I.forEach((x, n) => {
          x.classList.toggle("bad", v[n] !== s.a[n]);
          x.classList.toggle("good", v[n] === s.a[n]);
        });
        return v.every((x, n) => x === s.a[n])
          ? { ok: 1 }
          : {
              msg:
                s.miss?.(v) ||
                (s.nm
                  ? `Check ${s.nm
                      .filter((_, n) => v[n] !== s.a[n])
                      .map((x) => `{${x}}`)
                      .join(" and ")}.`
                  : ""),
            };
      },
    };
  },
};
