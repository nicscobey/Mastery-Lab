// The six end questions of a lesson made of steps, then the explanation. The
// server picks each question and checks it; this asks, and shows the solution.
import { $, shell, top0, view, Voice } from "../shell";
import { explainBox, go, showNext } from "../kit";
import { eq, T } from "./chem-text";
import { sumLine, twice, work } from "./run";
import { SAY } from "./say";
import { W } from "./widgets";

/** `part.extra`: a harder question, for anyone who wants it. It never counts. */
export function finalPart(el, part) {
  const { final } = shell.host;
  if (!final.answered.length) Voice.say(SAY.final);

  const draw = () => {
    top0();
    const { next } = shell.host.final;
    if (!next) return explain();
    const { number, view: q } = next;
    if (number > 1 && q.say) Voice.say(q.say);
    el.innerHTML = `<p class="small">Question ${number} of 6</p><div class="task"><h2>${T(q.h)}</h2>${q.eq ? eq(q.eq) : ""}<div class="one"><div class="side"><div class="sum"></div><div class="now"><h3>${T(q.st.ask)}</h3><div class="wd w-${q.st.w}"></div></div><div class="tell" aria-live="polite"></div><div class="row ctl"><button class="b main" id="chk">Check</button></div></div></div></div>`;
    const tell = $(".tell", el);
    let sending = false;
    const attempt = async () => {
      if (sending) return;
      const { empty, ...answer } = widget.read();
      if (empty) {
        tell.innerHTML = `<p>${T(empty)}</p>`;
        return view(tell);
      }
      tell.innerHTML = "";
      sending = true;
      widget.inputs?.forEach((x) => (x.disabled = true));
      const r = await shell.answer(el, answer);
      sending = false;
      if (!r) return widget.inputs?.forEach((x) => (x.disabled = false));
      const { message, why, sum } = r.reveal;
      const said = message ? `${T(message)} ` : "";
      $(".sum", el).innerHTML = sumLine({ sum }, !r.right);
      $(".now", el).outerHTML = "";
      $(".ctl", el).outerHTML = "";
      if (!r.right) tell.innerHTML = `<p>${twice(said, T(why)) ? "" : said}${T(why)}</p>`;
      Voice.say(r.right ? SAY.yes : SAY.no);
      go(el, number === 6 ? "Now say why" : "Next question", draw);
    };
    const widget = W[q.st.w]($(".wd", el), q.st, { quiz: true, submit: attempt });
    $("#chk", el).hidden = Boolean(widget.instant);
    $("#chk", el).onclick = attempt;
    $(".task", el).onkeydown = (e) => {
      if (e.key !== "Enter" || !e.target.matches("input")) return;
      e.preventDefault();
      void attempt();
    };
  };

  const explain = () => {
    const { why } = shell.host.final;
    el.innerHTML = '<div class="task"></div>';
    Voice.say(SAY.why);
    explainBox($(".task", el), {
      why: { ...why, did: T(why.did), model: T(why.model), nudge: T(why.nudge), start: T(why.start) },
      draft: shell.at.draft,
      put: (draft) => shell.put({ draft }),
      graded: true,
      sent: shell.sentLine(),
      save: (text, help) => shell.explain(el, text, help),
      done: () => {
        go(el, "See how I did", () => shell.done());
        if (!part.extra) return;
        $(".next", el).insertAdjacentHTML("beforebegin", '<button class="b" id="harder">Try one harder question first</button>');
        $("#harder", el).onclick = harder;
        showNext(el);
      },
    });
  };
  const harder = () => {
    top0();
    el.innerHTML = '<p class="small">This one doesn\'t count</p><div class="task"></div>';
    Voice.say(part.extra.say);
    work($(".task", el), part.extra, {
      last: true,
      done: (how) => {
        Voice.say(how === "clean" ? SAY.yes : SAY.shownlast);
        go(el, "See how I did", () => shell.done());
      },
    });
  };
  draw();
}
