// The BCA mole table: Before, Change, After. The equation is the column heads.
import { $, $$, shell, still } from "../shell";
import { amount, both, cells, given, num0, recipeOf, ROW_NAMES, same, subOf } from "../../mole-ratios/chem";
import { coefOf } from "./asks";
import { question } from "./draw";
const minus = "−";
/* upto: how many rows show. ask(row): true if the student fills that row. blank: empty boxes, for the notes page. */
export function bca(p, { upto = 3, ask = () => false, blank = false, hot = "" } = {}) {
  const r = recipeOf(p.r),
    V = cells(p),
    side = (j) => (j === p.know ? "know" : j === p.want ? "want" : "off");
  const cell = (row, j) => {
    const v = V[row][j],
      nm = r.i[j][2];
    if (ask(row) && !given(p, row, j))
      return `<input class="num" data-row="${row}" data-j="${j}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="${ROW_NAMES.find((x) => x[0] === row)[1]}, ${nm}">`;
    return blank ? '<b class="v hole"></b>' : `<b class="v" data-c="${row}${j}">${v}</b>`;
  };
  return `<table class="bca${r.i.length > 3 ? " four" : ""}"><thead><tr><th></th>${r.i.map((x, j) => `<th class="${side(j)}" data-op="${j ? (j === r.cut ? "→" : "+") : ""}"><small>${x[2]}</small><span>${x[0] > 1 ? `<i>${x[0]}</i> ` : ""}${x[1]}</span></th>`).join("")}</tr></thead><tbody>${ROW_NAMES.slice(
    0,
    upto,
  )
    .map(
      ([k, w]) =>
        `<tr class="${hot === k ? "hot" : ""}"><th scope="row"><b>${k}</b><small>${w}</small></th>${r.i.map((_, j) => `<td class="${side(j)}">${cell(k, j)}</td>`).join("")}</tr>`,
    )
    .join("")}</tbody></table>`;
}
/* The one calculation in the change row: the moles you know, times the mole ratio. */
export function ratioLine(p, blanks) {
  const [K, W] = both(p),
    box = (v, k, l) =>
      blanks
        ? `<input class="num" data-f="${k}" inputmode="numeric" autocomplete="off" aria-label="${l}">`
        : `<b class="lit c-${k === "top" ? "b" : "a"}">${v}</b>`;
  return `<div class="calc one rl"><span><b class="lit c-n" data-k="n">${num0(p.n)}</b> <s>mol ${K[1]}</s></span><span>×</span><span class="fr"><span>${box(W[0], "top", `Coefficient of ${W[2]}`)} mol ${W[1]}</span><span>${box(K[0], "bot", `Coefficient of ${K[2]}`)} <s>mol ${K[1]}</s></span></span><span>=</span><span class="want"><b data-k="out">${blanks ? "?" : num0(amount(p))}</b> mol ${W[1]}</span></div>`;
}
/* Arrows between any two things in a box: [from, to, color]. They run down, or up when the target is higher. */
export function joins(box, pairs) {
  const draw = () => {
    let sv = $(".wires", box);
    if (!sv) {
      box.insertAdjacentHTML("beforeend", '<svg class="wires" aria-hidden="true"></svg>');
      sv = $(".wires", box);
    }
    const o = box.getBoundingClientRect(),
      at = (e) => {
        const q = e.getBoundingClientRect();
        return { x: q.left - o.left + q.width / 2, t: q.top - o.top, b: q.bottom - o.top };
      };
    sv.innerHTML = pairs
      .map(([f, t, k]) => {
        const F = $(f, box),
          G = $(t, box);
        if (!F || !G) return "";
        const A = at(F),
          B = at(G),
          up = B.t < A.t,
          y0 = up ? A.t - 4 : A.b + 4,
          y1 = up ? B.b + 7 : B.t - 7,
          m = (y1 - y0) * 0.55,
          e = up ? 9 : -9;
        return `<g class="w-${k}"><path class="ln0" d="M${A.x} ${y0} C${A.x} ${y0 + m} ${B.x} ${y1 - m} ${B.x} ${y1}"/><path class="tip" d="M${B.x - 7} ${y1 + e} L${B.x} ${y1} L${B.x + 7} ${y1 + e}"/></g>`;
      })
      .join("");
  };
  draw();
  let w = box.offsetWidth;
  new ResizeObserver(() => {
    if (box.offsetWidth !== w) {
      w = box.offsetWidth;
      draw();
    }
  }).observe(box);
  document.fonts?.ready.then(draw);
}
/* What to say about one wrong cell. It always tells. */
export function cellHelp(p, row, j, v) {
  const r = recipeOf(p.r),
    x = r.i[j],
    V = cells(p),
    w = V[row][j],
    left = j < r.cut,
    k = r.i[p.know];
  if (row === "B")
    return !left
      ? `None of the ${x[2]} has been made yet, so it starts at <b>0</b>.`
      : w === "XS"
        ? `The question says there's excess ${x[2]}, so write <b>XS</b>.`
        : w === "?"
          ? `We don't know how much ${x[2]} there is. That's what we're finding, so write <b>?</b>.`
          : `You start with ${w} mol of ${x[2]}, so write <b>${w}</b>.`;
  if (row === "C") {
    if (same(v, w.replace(minus, "+")) || same(v, minus + w.slice(1)))
      return left
        ? `Right number. ${x[2][0].toUpperCase() + x[2].slice(1)} gets used up, so it needs a <b>minus</b> sign: <b>${w}</b>.`
        : `Right number. ${x[2][0].toUpperCase() + x[2].slice(1)} gets made, so it goes <b>up</b>: <b>${w}</b>.`;
    return j === p.know
      ? left
        ? `All ${num0(p.n)} mol of the ${x[2]} gets used up, so it's <b>${w}</b>.`
        : `You want to make ${num0(p.n)} mol of ${x[2]}, so it goes up by that much: <b>${w}</b>.`
      : `Work out the line below: ${num0(p.n)} × ${x[0]} ÷ ${k[0]} = ${w.slice(1)}. ${left ? "It gets used up, so it's" : "It gets made, so it's"} <b>${w}</b>.`;
  }
  return w === "XS"
    ? `The ${x[2]} was in excess, so there's still some left. Write <b>XS</b>.`
    : w === "?"
      ? `We never knew how much ${x[2]} there was to start with, so it stays <b>?</b>.`
      : `Add down the ${x[2]} column: ${V.B[j]} ${V.C[j].replace(/^([+−])/, "$1 ")} = <b>${w}</b>.`;
}
export function fracHelp(p, top, bot) {
  const [K, W] = both(p),
    say = `The one you want goes on top: ${coefOf(W)}. The one you know goes on the bottom: ${coefOf(K)}.`;
  if (top === K[0] && bot === W[0]) return `The fraction is upside down. ${say}`;
  if ((top !== W[0] && top === subOf(W)) || (bot !== K[0] && bot === subOf(K)))
    return `One of those is a <b>subscript</b>. It counts atoms, so it doesn't go here. ${say}`;
  return say;
}
export const tableDone = (p) => {
  const [K, W] = both(p);
  return `<p class="yes"><b>${num0(p.n)} mol ${K[1]}</b> ${p.know < recipeOf(p.r).cut && p.want >= recipeOf(p.r).cut ? "makes" : "needs"} <b>${num0(amount(p))} mol ${W[1]}</b>.</p>`;
};
/* Fill in a table, one row at a time. Each row is checked before the next one opens. */
export function tableAsk(el, api, p, { last, done, lines = {} }) {
  const row = ["B", "C", "A"],
    was = api.at || {};
  let s = was.row || 0,
    tries = 0,
    clean = !was.slip,
    told = false;
  if (was.row) {
    was.row = 0;
    was.slip = false;
  }
  const keep = () => s < 3 && api.save({ ...shell.at, row: s, slip: !clean });
  keep(); // leaving mid-table comes back to the same row
  const draw = (note) => {
    const k = row[s];
    tries = 0;
    el.innerHTML = `<h2>${question(p)}</h2>${bca(p, { upto: s + 1, ask: (x) => x === k, hot: k })}${s === 1 ? ratioLine(p, true) : ""}<div class="tell" aria-live="polite">${note || ""}</div><div class="row ctl2"><button class="b main" id="chk">Check</button><button class="b" id="shw">Show me</button></div>`;
    const I = $$(".num", el);
    I[0].focus({ preventScroll: true });
    if (s) $(".ctl2", el).scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    I.forEach(
      (i, n) =>
        (i.onkeydown = (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (I[n + 1] && !I[n + 1].value) I[n + 1].focus();
            else check();
          }
        }),
    );
    $("#chk", el).onclick = check;
    $("#shw", el).onclick = show;
  };
  const step = (note) => {
    if (++s < 3) {
      keep();
      draw(note);
      return note ? 0 : lines[row[s]] ? api.say(lines[row[s]]) : api.hush();
    }
    el.innerHTML = `<h2>${question(p)}</h2>${bca(p)}<div class="tell">${note || ""}${tableDone(p)}</div>`;
    done(clean, told);
  };
  const look = () => {
    const V = cells(p),
      [K, W] = both(p),
      t = $("[data-f=top]", el),
      b = $("[data-f=bot]", el),
      bad = [];
    if (t) {
      const T = parseFloat(t.value),
        B = parseFloat(b.value),
        ok = T > 0 && Math.abs(T * K[0] - B * W[0]) < 0.001;
      [t, b].forEach((i) => mk(i, ok));
      if (!ok) bad.push([t, fracHelp(p, T, B)]);
    }
    $$("[data-row]", el).forEach((i) => {
      const ok = same(i.value, V[i.dataset.row][i.dataset.j]);
      mk(i, ok);
      if (!ok) bad.push([i, cellHelp(p, i.dataset.row, +i.dataset.j, i.value)]);
    });
    return bad;
  };
  const mk = (i, ok) => {
    i.classList.toggle("bad", !ok);
    i.classList.toggle("good", ok);
  };
  const show = () => {
    clean = false;
    told = true;
    const k = row[s],
      js = recipeOf(p.r)
        .i.map((_, j) => j)
        .filter((j) => !given(p, k, j));
    if (s < 2 || !last) api.say(last ? "h3" : "h2");
    step(`<p>${s === 1 ? fracHelp(p) + "<br>" : ""}${js.map((j) => cellHelp(p, k, j, "")).join("<br>")}</p>`);
  };
  const check = () => {
    const e = $$(".num", el).find((i) => !i.value.trim());
    if (e) return e.focus();
    const bad = look();
    if (!bad.length) {
      told = false;
      return step();
    }
    clean = false;
    if (++tries > 1) return show();
    $(".tell", el).innerHTML = `<p>${bad
      .slice(0, 2)
      .map((b) => b[1])
      .join("<br>")}</p>`;
    api.say("m3h");
    bad[0][0].focus({ preventScroll: true });
    $(".ctl2", el).scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  };
  draw();
}
/* The whole table at once, with no help. send(value) checks it on the server; done gets that answer. */
export function tableQuiz(el, p, top, send, done) {
  el.innerHTML = `${top}<h2>${question(p)}</h2><p class="cap ctr">Fill in the BCA table.</p>${bca(p, { ask: () => true })}<div class="row ctl2"><button class="b main" id="chk">Check</button></div>`;
  const I = $$(".num", el);
  const V = cells(p);
  I[0].focus({ preventScroll: true });
  const check = async () => {
    const e = I.find((i) => !i.value.trim());
    if (e) return e.focus();
    const r = await send({ cells: Object.fromEntries(I.map((i) => [i.dataset.row + i.dataset.j, i.value])) });
    if (!r) return;
    I.forEach((i) => {
      const w = V[i.dataset.row][i.dataset.j];
      const ok = same(i.value, w);
      const td = i.parentNode;
      td.innerHTML = `${ok ? "" : '<s class="was"></s> '}<b class="v ${ok ? "ok" : "fix"}">${w}</b>`;
      if (!ok) $(".was", td).textContent = i.value;
    });
    $(".ctl2", el).outerHTML = "";
    if (!r.right) el.insertAdjacentHTML("beforeend", `<p class="cap ctr">The change for ${both(p)[1][2]}:</p>${ratioLine(p)}`);
    el.insertAdjacentHTML("beforeend", tableDone(p));
    done(r);
  };
  I.forEach((i, n) => {
    i.onkeydown = (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (I[n + 1] && !I[n + 1].value) I[n + 1].focus();
      else check();
    };
  });
  $("#chk", el).onclick = check;
}
