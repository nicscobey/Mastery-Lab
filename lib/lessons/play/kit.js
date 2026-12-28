// Small pieces every lesson uses: the button that goes on, showing hidden
// words before moving on, and the box where a student explains a mistake.
import { $, $$, still, view } from "./shell";

/** Scrolls to the button that goes on, with the answer above it when both fit (else to the answer: the button says "Keep reading"). */
export function showNext(el) {
  const next = $(".next", el);
  const said = $$(".tell:not(:empty),.yes", el).at(-1);
  const both = !said || next.getBoundingClientRect().bottom - said.getBoundingClientRect().top <= $("#stage").clientHeight;
  view(both ? next : said);
}

/** Adds the button that goes on. */
export function go(el, label, fn) {
  el.insertAdjacentHTML("beforeend", `<button class="b main next">${label}</button>`);
  const b = $(".next", el);
  b.onclick = fn;
  showNext(el);
  return b;
}
export const see = (e) => e.scrollIntoView({ block: "end", behavior: still ? "auto" : "smooth" });

const goodAnswer = (model, extra = "") => `<div class="cmp"><b>One good answer</b>${model}</div>${extra}`;

/**
 * A reason in the student's own words. The lesson never marks it right. It
 * checks the length and for one key word, then shows a model answer. What
 * they type only ever goes in as text.
 *
 * o: { why: WhyPrompt, picture, draft: {text, help}, put(draft), graded,
 *      save(text, help) gives true once it's kept, sent: the line under it, done() }
 */
export function explainBox(box, o) {
  const { why } = o;
  const KEY = new RegExp(why.key, "i");
  let asked = 0;
  let help = Boolean(o.draft?.help);
  const draw = (text) => {
    box.innerHTML = `<h2>Why was ${why.who} wrong?</h2><p class="cap ctr">${why.did}</p>${o.picture ?? ""}<label class="wl">Write one or two sentences in your own words.<textarea rows="3" maxlength="1500"></textarea></label><div class="tell" aria-live="polite"></div><div class="row ctl2 ctl"><button class="b main" id="chk">Compare my answer</button><button class="b" id="shw">Show me</button></div>`;
    const t = $("textarea", box);
    const T = $(".tell", box);
    t.value = text;
    t.focus({ preventScroll: true });
    t.oninput = () => o.put({ text: t.value, help });
    $("#chk", box).onclick = async () => {
      const few = new Set(t.value.toLowerCase().match(/[\p{L}\d₀-₉]+/gu)).size < 6;
      if (few || (!KEY.test(t.value) && !asked++)) {
        T.innerHTML = `<p>${few ? "Write a sentence with at least six different words." : why.nudge} You could start with "${why.start}" If you're not sure, press Show me.</p>`;
        t.focus({ preventScroll: true });
        return view(T);
      }
      if (o.graded) {
        const buttons = $$(".ctl2 button", box);
        const wait = (on) => [...buttons, t].forEach((x) => (x.disabled = on));
        wait(true);
        if (!(await o.save(t.value.trim(), help))) return wait(false);
      }
      const picture = $(".rec", box);
      if (picture) picture.outerHTML = "";
      $(".ctl2", box).outerHTML = "";
      T.innerHTML = goodAnswer(
        why.model,
        o.graded
          ? `<small>${o.sent}${help ? " Written with help." : ""}</small>`
          : '<p class="yes">Does yours have the same idea? If something\'s missing, add it now.</p>',
      );
      return o.done();
    };
    $("#shw", box).onclick = () => {
      help = true;
      const keep = t.value;
      o.put({ text: keep, help });
      T.innerHTML = goodAnswer(why.model);
      t.closest("label").hidden = true;
      $(".ctl2", box).innerHTML = '<button class="b main" id="mine">Hide it, and write mine</button>';
      $("#mine", box).onclick = () => draw(keep);
      $("#mine", box).focus({ preventScroll: true });
      view($(".ctl2", box));
    };
  };
  draw(o.draft?.text || "");
}

/** When words are still hidden below the screen, the button that goes on says so, and shows them first. */
export function keepReading() {
  const stage = $("#stage");
  const button = () => $(".next", stage);
  const hidden = () => {
    const n = button();
    if (!n) return 0;
    const cut = n.getBoundingClientRect().top - 2;
    const wrong = $(".bad", stage) || !$(".fx", stage);
    return Math.max(
      0,
      ...$$(`.cap,.tell:not(:empty),.yes,.calc,.cmp${wrong ? ",.ln" : ""}`, stage)
        .filter((x) => !x.closest(".paper"))
        .map((x) => x.getBoundingClientRect().bottom - cut),
    );
  };
  const label = () => {
    const n = button();
    if (!n) return;
    if (hidden() > 8 && stage.scrollTop + stage.clientHeight < stage.scrollHeight - 4) {
      n.dataset.l ||= n.textContent;
      if (n.textContent !== "Keep reading ↓") n.textContent = "Keep reading ↓";
    } else if (n.dataset.l) {
      n.textContent = n.dataset.l;
      n.removeAttribute("data-l");
    }
  };
  stage.addEventListener("scroll", label, { passive: true });
  new ResizeObserver(label).observe(stage);
  new MutationObserver(() => requestAnimationFrame(label)).observe(stage, { childList: true, subtree: true });
  stage.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest(".next")?.dataset.l) return;
      e.stopPropagation();
      e.preventDefault();
      stage.scrollTo({ top: stage.scrollTop + Math.min(hidden() + 20, stage.clientHeight * 0.7), behavior: still ? "auto" : "smooth" });
    },
    true,
  );
}
