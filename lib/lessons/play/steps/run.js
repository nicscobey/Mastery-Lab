// A lesson made of steps. A part is a list of screens. One kind teaches:
// { h, fig, cap, say }, with `on` for a screen that does something first.
// The other asks: { skill, in, ok, v: [first, spare] }, where the spare comes
// after a miss and asks only for the kinds of steps that were missed.
import { $, shell, top0, view, Voice } from "../shell";
import { go } from "../kit";
import { eq, T } from "./chem-text";
import { wireAll } from "./pictures";
import { SAY } from "./say";
import { W } from "./widgets";

/** The kinds of steps missed in the question on screen. */
let missed = new Set();

/** Whether a mistake's own message already says what the explanation starts with. */
export const twice = (a, b) => {
  const start = (x) =>
    (x || "")
      .replace(/<[^>]*>/g, "")
      .split(" ")
      .slice(0, 3)
      .join(" ");
  return Boolean(a) && start(a) === start(b);
};
export const sumLine = (step, fixed) =>
  `<div class="dl ${fixed ? "fixd" : ""}">${step.lab ? `<b>${step.lab}</b>` : ""}<span>${T(step.sum)}</span></div>`;

/** The parts that teach and practice. `at`: { i: the screen, v: which version, draft, miss }. */
export function runPart(el, part, at) {
  const { items } = part;
  let i = at.i || 0;
  let v = at.v || 0;
  let clean = true;
  missed = new Set(at.miss);

  const put = (draft) => shell.put({ i, v, draft, miss: [...missed] }, `${shell.part}:${i}:${v}:${draft?.s ?? 0}`);
  const move = (screen, version = 0) => {
    i = screen;
    v = version;
    put();
  };
  const nextPart = () => (shell.practicing ? shell.done(clean) : shell.go(shell.part + 1));

  const teach = (s) => {
    el.className = "teach";
    el.innerHTML = `<h2>${T(s.h)}</h2>${s.fig ? `<div class="fig">${s.fig()}</div>` : ""}${s.cap ? `<div class="cap ctr">${T(s.cap)}</div>` : ""}<div class="foot"></div>`;
    Voice.say(s.say);
    const foot = $(".foot", el);
    const label = shell.practicing && i === items.length - 1 ? "Back to my results" : s.b || "Next";
    const ready = () =>
      go(foot, label, () => {
        move(i + 1);
        run();
      });
    s.on?.(el, ready);
    wireAll(el);
    if (!s.on) ready();
    if (i === 0 && part.jump && !shell.practicing && !at.stay) {
      foot.insertAdjacentHTML("afterbegin", '<button class="b jump">I know this already. Test me</button>');
      $(".jump", foot).onclick = () => jump(0);
    }
  };

  const ask = (s) => {
    const last = v > 0;
    Voice.say(last ? SAY.again : s.in);
    el.innerHTML = '<div class="task"></div>';
    work($(".task", el), s.v[v], {
      last,
      draft: at.draft,
      skill: s.skill,
      put,
      done: (how) => {
        at.draft = null;
        if (how === "clean") Voice.say(last ? SAY.yes2 : s.ok || SAY.yes);
        else if (how === "miss") Voice.say(last ? SAY.move : s.v.length > 1 ? SAY.fixed : SAY.yes);
        else Voice.say(last ? SAY.shownlast : SAY.shown);
        const again = how !== "clean" && !last && s.v.length > 1;
        if (how !== "clean" && last) shell.tricky(missed.size ? [...missed] : [s.skill]);
        if (shell.practicing && !again) {
          clean = how === "clean";
          return go(el, "Back to my results", () => shell.done(clean));
        }
        if (again) move(i, 1);
        else move(i + 1);
        go(el, again ? "Try a new one" : i >= items.length ? "Continue" : "Next", run);
      },
    });
  };

  const run = () => {
    if (i >= items.length) return nextPart();
    top0();
    el.className = "";
    if (items[i].v) ask(items[i]);
    else teach(items[i]);
  };

  /* A quick way through for someone who already knows this part. */
  const jump = (n) => {
    if (n === 0) shell.event("jump", { part: part.name });
    if (n >= part.jump.length) {
      Voice.say(SAY.skip);
      el.innerHTML = "<h2>You know this part already</h2>";
      return go(el, "Skip ahead", nextPart);
    }
    top0();
    el.className = "";
    el.innerHTML = `<p class="small">Quick check ${n + 1} of ${part.jump.length}</p><div class="task"></div>`;
    Voice.say(SAY.jump);
    work($(".task", el), part.jump[n], {
      quiz: true,
      done: (how) => {
        if (how === "clean") {
          Voice.say(SAY.yes);
          return go(el, "Next", () => jump(n + 1));
        }
        Voice.say(SAY.noskip);
        go(el, "Show me this part", () => {
          at.stay = true;
          run();
        });
      },
    });
  };
  run();
}

/**
 * One question: { h, eq, fig(n), side, st: [steps], yes }. Each step is
 * { w: the widget, ask, sk: its skill, why, hint, sum } plus what the widget
 * needs. Two tries, then the step is shown. In a quick check (`quiz`), one.
 * `done` hears "clean", "miss" (fixed it themselves) or "shown".
 */
export function work(host, p, api) {
  const { quiz, last } = api;
  const steps = p.st;
  if (!last && !quiz && !api.draft) missed = new Set();
  const known = (s) => s.given || (last && missed.size && !missed.has(s.sk));
  const had = api.draft?.s || 0;
  let i = 0;
  let tries = 0;
  let widget;
  let clean = api.draft?.clean ?? true;
  let told = false;

  const helpLabel = last ? "Hint" : "Show me";
  host.innerHTML = `<h2>${T(p.h)}</h2>${p.eq ? eq(p.eq) : ""}<div class="${p.side ? "duo" : "one"}">${p.fig ? '<div class="fig"></div>' : ""}<div class="side"><div class="sum"></div><div class="now"></div><div class="tell" aria-live="polite"></div><div class="row ctl"><button class="b main" id="chk">Check</button>${quiz ? "" : `<button type="button" class="b" id="shw">${helpLabel}</button>`}</div></div></div>`;
  const now = $(".now", host);
  const tell = $(".tell", host);
  const sum = $(".sum", host);
  const check = $("#chk", host);
  const help = $("#shw", host);

  const paint = () => {
    const f = $(".fig", host);
    if (!f) return;
    f.innerHTML = p.fig(i);
    wireAll(f);
  };
  const add = (s, fixed) => {
    if (s.sum) sum.insertAdjacentHTML("beforeend", sumLine(s, fixed));
  };
  const open = () => {
    while (i < steps.length && (known(steps[i]) || i < had)) add(steps[i++]);
    paint();
    if (i >= steps.length) return finish();
    const s = steps[i];
    tries = 0;
    host.step = s; // for the tests that play a lesson as a student
    const label = steps.length > 1 && s.lab ? `<b class="lb">${s.lab}</b>` : "";
    now.innerHTML = `${s.ask ? `<h3>${label}${T(s.ask)}</h3>` : ""}<div class="wd w-${s.w}"></div>`;
    widget = W[s.w]($(".wd", now), s, { quiz, submit: attempt });
    check.hidden = Boolean(widget.instant);
    if (help) {
      help.hidden = false;
      help.textContent = helpLabel;
    }
    if (i || innerWidth <= 860)
      requestAnimationFrame(() => {
        view(tell.innerHTML ? tell : $(".ctl", host));
        view(now);
      });
  };
  const finish = () => {
    $(".ctl", host).outerHTML = "";
    now.outerHTML = "";
    host.step = null;
    if (p.yes) tell.insertAdjacentHTML("beforeend", `<p class="yes">${T(p.yes)}</p>`);
    api.done(clean ? "clean" : told ? "shown" : "miss");
  };
  const next = (fixed) => {
    add(steps[i], fixed);
    i++;
    api.put?.({ s: i, clean });
    open();
  };
  const miss = (s) => {
    clean = false;
    const skill = s.sk || api.skill;
    if (!last && !quiz && skill) missed.add(skill);
  };
  const reveal = (message = "") => {
    const s = steps[i];
    told = true;
    tell.innerHTML = `<p>${twice(message, T(s.why)) ? "" : message}${T(s.why)}</p>`;
    next(true);
    if (i >= steps.length) return;
    tell.classList.add("up");
    requestAnimationFrame(() => tell.scrollIntoView({ block: "start" }));
    Voice.say(quiz ? SAY.no : last ? SAY.shownlast : SAY.shown);
  };
  const attempt = () => {
    if (i >= steps.length) return;
    const s = steps[i];
    const r = widget.check();
    tell.classList.remove("up");
    if (r.empty) {
      tell.innerHTML = `<p>${T(r.empty)}</p>`;
      return view(tell);
    }
    if (r.ok) {
      tell.innerHTML = s.good ? `<p class="yes">${T(s.good)}</p>` : "";
      next();
      if (i < steps.length) Voice.say(SAY.step);
      return;
    }
    miss(s);
    const message = r.msg ? `${T(r.msg)} ` : "";
    if (quiz || ++tries > 1 || r.over) return reveal(message);
    const hint = T(s.hint || s.why);
    tell.innerHTML = r.only ? `<p>${message}</p>` : `<p>${twice(message, hint) ? "" : message}${hint}</p>`;
    Voice.say(SAY.hint);
    widget.after?.();
    view($(".ctl", host));
    view(tell);
  };
  check.onclick = attempt;
  host.onkeydown = (e) => {
    if (e.key !== "Enter" || !e.target.matches("input")) return;
    e.preventDefault();
    attempt();
  };
  help?.addEventListener("click", () => {
    const s = steps[i];
    miss(s);
    if (last && !tries) {
      tries++;
      tell.innerHTML = `<p>${T(s.hint || s.why)}</p>`;
      help.textContent = "Show me";
      Voice.say(SAY.hint);
      return view(tell);
    }
    shell.event("show_me", { part: shell.lesson.parts[shell.part] });
    reveal();
  });
  open();
  wireAll(host);
}

/** Notes on paper: blanks to fill in from memory, then the finished page. `notes(f)` wraps each blank in f. */
export function notesPart(el, part) {
  const page = (full) => T(part.notes((x) => (full ? `<mark>${x}</mark>` : "<u></u>")));
  Voice.say(SAY.n1);
  el.innerHTML = `<h2>Make your notes</h2><p class="cap ctr">On paper, fill in the blanks from memory.</p><div class="paper">${page(false)}<p><b>What I want to remember, or ask about:</b></p><p class="rule"></p></div>`;
  top0();
  go(el, "Check my notes", () => {
    Voice.say(SAY.n2);
    $(".next", el).outerHTML = "";
    $(".cap", el).textContent = "Fix anything that's different, or that you left blank.";
    $(".paper", el).innerHTML = page(true);
    top0();
    go(el, "My notes are ready", () => shell.go(shell.part + 1));
  });
  top0();
}
