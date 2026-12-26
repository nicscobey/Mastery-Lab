// The six end questions of the mole ratios lesson, then the explanation.
// The server picks each question and checks it; this asks, and shows the solution.
import { $, shell, top0 } from "../shell";
import { explainBox, go } from "../kit";
import { both, questionText, recipeOf, subOf } from "../../mole-ratios/chem";
import { nameParts, ratioAsk, rightWork, SAID, wrongWork } from "./asks";
import { tableQuiz } from "./bca";
import { flow, question, recipe, wire } from "./draw";

export function showIt(el, api) {
  const first = shell.host.final.answered.length;
  if (!first) api.say("s1");

  const draw = () => {
    top0();
    const { next } = shell.host.final;
    if (!next) return explain();
    const { number, view } = next;
    if (first && number === first + 1) api.say("s0");
    const top = `<p class="small">Question ${number} of 6</p>`;
    el.innerHTML = "";
    const send = (value) => shell.answer(el, value);
    /* Says how it went, names a mistake it recognizes, and goes on. */
    const after = (r, box) => {
      if (r.right) api.say("sok");
      else api.say(["parts", "ratio", "mistake"].includes(view.kind) ? "snr" : "sno");
      if (r.reveal.slip)
        (box ?? el).insertAdjacentHTML(box ? "afterend" : "beforeend", `<div class="tell"><p>${SAID[r.reveal.slip]}</p></div>`);
      go(el, number === 6 ? "Now say why" : "Next question", draw);
    };

    if (view.kind === "parts") {
      const x = recipeOf(view.r).i[view.j];
      el.innerHTML = `${top}<h2>Name the parts of ${view.of}</h2>${recipe(view.r)}`;
      const side = view.j < recipeOf(view.r).cut ? "reactant" : "product";
      return nameParts(el, [view.of, x[0], subOf(x), x[1], side], (_, r) => after(r), { send });
    }
    if (view.kind === "ratio") {
      const { i } = recipeOf(view.r);
      el.innerHTML = `${top}<h2>What's the mole ratio of ${i[view.i][2]} to ${i[view.j][2]}?</h2>${recipe(view.r)}`;
      return ratioAsk(el, view.r, view.i, view.j, (_, r) => after(r), { send });
    }
    if (view.kind === "table") return tableQuiz(el, view.p, top, send, (r) => after(r));

    /* One number: how many moles. For someone's wrong work, what it should be. */
    const { p } = view;
    const formula = both(p)[1][1];
    const wrong = view.kind === "mistake";
    el.innerHTML = wrong
      ? top + wrongWork(p)
      : `${top}<h2>${question(p)}</h2>${recipe(p.r)}<form class="ask fx"><input class="num" inputmode="decimal" autocomplete="off" aria-label="Your answer to: ${questionText(p)}"><span>mol ${formula}</span></form>`;
    if (wrong) api.say("m3");
    const f = $(".fx", el);
    f.insertAdjacentHTML("beforeend", '<button class="b main">Check</button>');
    const i = $("input", f);
    i.focus({ preventScroll: true });
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (i.disabled) return;
      if (Number.isNaN(parseFloat(i.value.replace(",", ".")))) return i.focus();
      i.disabled = true;
      const r = await send({ value: i.value });
      if (!r) return void (i.disabled = false);
      $("button", f).outerHTML = "";
      i.classList.add(r.right ? "good" : "bad");
      if (wrong) rightWork(el, p);
      else {
        $(".rec", el).outerHTML = flow(p);
        el.insertBefore(f, $(".flow", el));
        wire(el, ["n", "a", "k", "b"]);
      }
      after(r, f);
    };
  };

  const explain = () => {
    const { why } = shell.host.final;
    const { picture } = why;
    el.innerHTML = '<div class="wy"></div>';
    api.say("m4");
    explainBox($(".wy", el), {
      why,
      picture: picture ? recipe(picture.r, picture.know, picture.want) : "",
      draft: shell.at.draft,
      put: (draft) => shell.put({ draft }),
      graded: true,
      sent: shell.sentLine(),
      save: (text, help) => shell.explain(el, text, help),
      done: () => go(el, "See how I did", () => shell.done()),
    });
  };
  draw();
}
