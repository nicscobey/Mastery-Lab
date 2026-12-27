// The screen every lesson plays in: the bar at the top, the parts, the stage,
// the words panel and the voice. It lives inside its own root (a shadow
// root), so a lesson's styles and ids never touch the rest of the site.
//
// The page gives it a `host` (app/ui/lessons/lesson-player.tsx): where the
// student is, and what to do when they move, answer or leave. Nothing here
// knows about accounts, scores or the database.
//
// One lesson plays at a time, so what's open is kept here, in the module.

let root = null;
export const $ = (selector, from = root) => from.querySelector(selector);
export const $$ = (selector, from = root) => [...from.querySelectorAll(selector)];
export const active = () => root.activeElement;
export const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion:reduce)").matches;
export const top0 = () => {
  $("#stage").scrollTop = 0;
};
/** Brings something into view with the least movement. */
export const view = (el, block = "nearest") => el?.scrollIntoView({ block, behavior: still ? "auto" : "smooth" });

const stroke = (d) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  close: stroke("M6 6l12 12M18 6L6 18"),
  again: stroke("M4 5v5h5M4.5 10a8 8 0 1 1-.4 4"),
  on: stroke("M4 9v6h4l5 4V5L8 9zM17 8.5a5 5 0 0 1 0 7M19.5 6a9 9 0 0 1 0 12"),
  off: stroke("M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5"),
};

/** A clip's file name comes from its words, so changed words are a new file. */
export const clipName = (text) => {
  let h = 5381;
  for (const c of text) h = ((h * 33) ^ c.codePointAt(0)) >>> 0;
  return h.toString(36);
};

/* ---------- Voice: one clip at a time, with its words always shown ---------- */
export const Voice = {
  on: true,
  rate: 1,
  audio: null,
  last: "",
  say(text) {
    this.stop();
    this.last = text;
    const p = $("#pv p");
    p.textContent = text;
    p.scrollTop = 0;
    if (!this.on || !text) return;
    const a = (this.audio ||= new Audio());
    const talking = (on) => $("#pv .av")?.classList.toggle("talk", on);
    a.src = `/lessons/audio/${clipName(text)}.mp3`;
    a.playbackRate = this.rate;
    a.onplaying = () => talking(true);
    a.onended = a.onpause = () => talking(false);
    // Blocked until the first tap, or no sound here: the words are on the screen.
    a.play().catch(() => {});
  },
  hush() {
    this.stop();
    this.last = "";
    $("#pv p").textContent = "";
  },
  stop() {
    this.audio?.pause();
    $("#pv .av")?.classList.remove("talk");
  },
};

const mute = () => {
  const b = $(".mute");
  b.innerHTML = Voice.on ? ICON.on : ICON.off;
  b.setAttribute("aria-label", Voice.on ? "Turn the voice off" : "Turn the voice on");
};

const wordsOpen = (on) => {
  $("#gloss").hidden = !on;
  $(on ? "#gx" : "#words").focus();
};

/* ---------- What's open ---------- */
export const shell = {
  host: null,
  lesson: null,
  /** The part on screen. */
  part: 0,
  /** The furthest part opened: a student may go back to any part up to it. */
  reached: 0,
  /** Skills missed twice in practice, for the list at the end. */
  hard: [],
  /** Where in the part they are, as last saved. */
  at: {},
  /** One skill practiced again from the score page. */
  get practicing() {
    return this.host.practice;
  },
  partName() {
    return this.lesson.parts[this.part];
  },
  lastPart() {
    return this.lesson.parts.length - 1;
  },

  /** Opens a part on an empty stage. */
  go(part, at = {}) {
    if (part !== this.part || !this.started) this.event("part_started", { part: this.lesson.parts[part] });
    this.started = true;
    this.part = part;
    this.reached = Math.max(this.reached, part);
    this.put(at);
    this.drawSteps();
    const stage = $("#stage");
    stage.innerHTML = "<div></div>";
    stage.scrollTop = 0;
    this.lesson.play(stage.firstElementChild, part, at);
  },
  drawSteps() {
    const final = this.part === this.lastPart();
    const mayOpen = (n) => !this.practicing && n !== this.part && (this.host.preview || (n <= this.reached && !final));
    $(".steps").style.setProperty("--n", this.lesson.parts.length);
    $(".steps").innerHTML = this.lesson.parts
      .map(
        (name, n) =>
          `<button data-go="${n}" class="${n < this.part ? "past" : ""}" ${n === this.part ? 'aria-current="step"' : ""} ${mayOpen(n) ? "" : "disabled"}>${name}</button>`,
      )
      .join("");
  },
  /** Remembers the place. `step` names it for the time spent: a new name is a step done. */
  put(at, step = `${this.part}:${at.step ?? ""}:${at.i ?? ""}:${at.s ?? ""}`) {
    this.at = at;
    if (step !== this.step) this.event("step", { part: this.lesson.parts[this.part] });
    this.step = step;
    this.host.put({ v: 1, part: this.lesson.parts[this.part], reached: this.lesson.parts[this.reached], hard: this.hard, at });
  },
  event(type, detail = {}) {
    this.host.event(type, detail);
  },
  tricky(skills) {
    for (const k of skills) if (k && !this.hard.includes(k)) this.hard.push(k);
  },

  /**
   * Sends one end question's answer. The buttons in `el` wait meanwhile. Gives
   * back what the server said, or null if it couldn't be reached: then the
   * question stays open, with a line saying to try again.
   */
  async answer(el, value) {
    if (this.sending) return null;
    this.sending = true;
    const buttons = $$("button,input", el).filter((b) => !b.disabled);
    buttons.forEach((b) => (b.disabled = true));
    $(".unsent", el)?.remove();
    const r = await this.host.answer(this.host.final.next.number, value);
    this.sending = false;
    if (r) {
      this.host.final = r.final;
      return r.result;
    }
    buttons.forEach((b) => (b.disabled = false));
    el.insertAdjacentHTML(
      "beforeend",
      '<div class="tell unsent" role="alert"><p>That didn\'t go through. Check your connection, then press the button again.</p></div>',
    );
    view($(".unsent", el));
    return null;
  },
  sentLine() {
    return this.host.preview
      ? "A student's answer is saved here, and their teacher reads it."
      : "Your answer is saved. Your teacher reads this one.";
  },
  /** Keeps what they wrote after the sixth question. */
  async explain(el, text, help) {
    $(".unsent", el)?.remove();
    const ok = await this.host.explain(text, help);
    if (!ok) {
      el.insertAdjacentHTML(
        "beforeend",
        '<div class="tell unsent" role="alert"><p>That didn\'t save. Check your connection, then press the button again.</p></div>',
      );
      view($(".unsent", el));
    }
    return ok;
  },
  /** The lesson is finished, or the skill they came to practice is. */
  done(clean = true) {
    Voice.stop();
    if (this.host.preview) return this.previewEnd();
    // Pressing again while the score page loads would only start loading it over.
    if (Date.now() - (this.doneAt ?? 0) < 5000) return;
    this.doneAt = Date.now();
    this.host.done(clean);
  },
  /** A student goes on to their score page. A teacher trying it has none, so the preview ends here. */
  previewEnd() {
    const right = this.host.final.answered.filter((a) => a.right).length;
    $("#stage").innerHTML =
      `<div class="wb0"><h2>You got ${right} of 6</h2><p>This was a preview, so nothing was saved. Here, a student sees their score, their explanation, and what to practice.</p><div class="row"><button class="b main" id="off">Leave the lesson</button><button class="b" id="six">Try six new questions</button></div></div>`;
    $("#off").onclick = () => this.host.leave();
    $("#six").onclick = async (e) => {
      e.currentTarget.disabled = true;
      if (await this.host.again()) this.go(this.lastPart());
      else $("#six").disabled = false;
    };
    $("#off").focus({ preventScroll: true });
  },
  /** Covers the lesson when it can't go on here. */
  stopWith(title, text) {
    Voice.stop();
    $(".steps").innerHTML = "";
    $("#stage").innerHTML =
      `<div class="wb0"><h2></h2><p></p><div class="row"><button class="b main" id="off">Leave the lesson</button></div></div>`;
    $("#stage h2").textContent = title;
    $("#stage p").textContent = text;
    $("#off").onclick = () => this.host.leave();
    Voice.hush();
  },
};

/* Back where they were. Part names are kept, not positions, so a part added later doesn't move anyone. */
function resume() {
  const { lesson, host } = shell;
  const was = host.place;
  const last = shell.lastPart();
  if (host.practice) {
    const spot = lesson.skills[host.practice];
    return spot ? shell.go(spot[0], { ...spot[1] }) : host.leave();
  }
  if (host.final.answered.length || host.startAtEnd) {
    shell.hard = was?.hard ?? [];
    shell.reached = last;
    if (!host.final.answered.length || host.final.answered.length === 6) return shell.go(last, was?.at?.draft ? was.at : {});
    return welcome(last, {}, `question ${host.final.answered.length + 1} of 6`);
  }
  const part = was ? lesson.parts.indexOf(was.part) : -1;
  const moved = part > 0 || (part === 0 && Object.keys(was.at ?? {}).length > 0);
  if (!moved) return shell.go(0);
  shell.hard = was.hard ?? [];
  shell.reached = Math.max(part, lesson.parts.indexOf(was.reached));
  return welcome(part, was.at ?? {}, "");
}
function welcome(part, at, where) {
  $(".steps").innerHTML = "";
  $("#stage").innerHTML =
    `<div class="wb0"><h2>Welcome back</h2><p>You were on <b>${shell.lesson.parts[part]}</b>${where ? `, ${where}` : ""}.</p><div class="row"><button class="b main" id="on">Pick up where I left off</button>${where ? "" : '<button class="b" id="over">Start over</button>'}</div></div>`;
  Voice.say(WELCOME);
  $("#on").focus({ preventScroll: true });
  $("#on").onclick = () => shell.go(part, at);
  if ($("#over"))
    $("#over").onclick = () => {
      shell.hard = [];
      shell.reached = 0;
      shell.go(0);
    };
}
export const WELCOME = "Welcome back. You can pick up right where you left off.";

/**
 * Puts a lesson on the page, inside `into`, and starts it.
 * `lesson`: { title, parts: [names], words: [[word, meaning]], wordsNote, skills: { id: [part, place] }, play(el, part, at), setup() }
 */
export function openLesson(into, lesson, host) {
  root = into;
  Object.assign(shell, { host, lesson, part: 0, reached: 0, hard: [], at: {}, step: null, started: false, sending: false });
  const box = document.createElement("div");
  box.id = "player";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", `Lesson: ${host.title}`);
  box.innerHTML = `<div class="bar"><button class="ic" id="exit" aria-label="Leave the lesson">${ICON.close}</button><b>${host.title}</b><span id="saved" role="status"></span><button class="wb" id="slow" aria-pressed="${Voice.rate < 1}" aria-label="Slower voice">Slower</button><button class="wb" id="words">Words</button></div>
    <div id="gloss" class="over" role="region" aria-label="Words in this lesson" hidden><div class="row"><h3>Words in this lesson</h3><button class="b" id="gx">Close</button></div><dl>${lesson.words.map(([w, d]) => `<div><dt>${w}</dt><dd>${d}</dd></div>`).join("")}</dl>${lesson.wordsNote ? `<p class="small">${lesson.wordsNote}</p>` : ""}</div>
    <nav class="steps" aria-label="Parts of the lesson"></nav><div id="stage"></div>
    <div id="pv"><div class="voice"><div class="av"><span class="bars"><i></i><i></i><i></i><i></i></span></div><p aria-live="polite"></p><button class="ic again" aria-label="Hear it again">${ICON.again}</button><button class="ic mute"></button></div></div>`;
  root.append(box);
  mute();
  $("#exit").onclick = () => host.leave();
  $("#words").onclick = () => wordsOpen($("#gloss").hidden);
  $("#gx").onclick = () => wordsOpen(false);
  $(".again").onclick = () => Voice.last && Voice.say(Voice.last);
  $(".mute").onclick = () => {
    Voice.on = !Voice.on;
    if (!Voice.on) Voice.stop();
    mute();
  };
  $("#slow").onclick = (e) => {
    Voice.rate = Voice.rate < 1 ? 1 : 0.8;
    if (Voice.audio) Voice.audio.playbackRate = Voice.rate;
    e.currentTarget.setAttribute("aria-pressed", Voice.rate < 1);
  };
  $(".steps").onclick = (e) => {
    const b = e.target.closest("[data-go]");
    if (b) shell.go(Number(b.dataset.go));
  };
  box.addEventListener("keydown", keys);
  // For the teacher: where they were shown a step. The end's own Show me is kept with what they write.
  $("#stage").addEventListener(
    "click",
    (e) => {
      const b = e.target.closest("button");
      if (b?.textContent === "Show me" && shell.part !== shell.lastPart()) shell.event("show_me", { part: shell.partName() });
    },
    true,
  );
  lesson.setup?.();
  const stopKeyboard = roomForKeyboard(box);
  resume();
  return {
    /** The line in the bar: "Saved", or what's wrong. */
    note(text) {
      const s = $("#saved");
      if (s && s.textContent !== text) s.textContent = text;
    },
    stopWith: (title, text) => shell.stopWith(title, text),
    close() {
      Voice.stop();
      stopKeyboard();
      box.remove();
    },
  };
}

/* Tab stays inside the lesson. Escape closes the words first, then leaves. */
function keys(e) {
  if (e.key === "Escape") return $("#gloss").hidden ? shell.host.leave() : wordsOpen(false);
  if (e.key !== "Tab") return;
  const inside = $$("button:not(:disabled,[hidden]),input:not(:disabled),textarea:not(:disabled),summary", $("#player")).filter(
    (x) => x.offsetParent,
  );
  const a = active();
  if (e.shiftKey && (a === inside[0] || !a)) {
    e.preventDefault();
    inside.at(-1)?.focus();
  } else if (!e.shiftKey && (a === inside.at(-1) || !a)) {
    e.preventDefault();
    inside[0]?.focus();
  }
}

/* On a phone or tablet the keyboard covers the bottom of the page, and Safari doesn't move a page that picks the
   next box by itself. So while someone types, the lesson fits above the keyboard, with the box they're in showing. */
function roomForKeyboard(box) {
  const V = window.visualViewport;
  if (!V) return () => {};
  const typing = () => {
    const e = active();
    return e?.matches("textarea,input:not([type=range],[type=checkbox],[type=radio])") ? e : null;
  };
  const show = () => {
    const e = typing();
    const s = $("#stage");
    if (!e || !s.contains(e) || !box.classList.contains("typing")) return;
    const r = e.getBoundingClientRect();
    const S = s.getBoundingClientRect();
    if (r.top < S.top + 80 || r.bottom > S.bottom - 24)
      s.scrollTop += (r.top + Math.min(r.bottom, r.top + 120)) / 2 - (S.top + S.bottom) / 2;
    // Show Check too, when both fit.
    const check = $("#chk");
    const below = check ? check.getBoundingClientRect().bottom + 8 - S.bottom : 0;
    if (below > 0 && e.getBoundingClientRect().top - below > S.top + 80) s.scrollTop += below;
  };
  const fit = () => {
    const under = Math.max(0, box.getBoundingClientRect().bottom - V.height - V.offsetTop);
    // A keyboard, not a pinch or Safari's own bars.
    const open = Boolean(typing()) && V.scale < 1.05 && innerHeight - V.height > 150;
    box.classList.toggle("typing", open);
    box.style.paddingBottom = open ? `${Math.max(0, under)}px` : "";
    box.style.paddingTop = open && V.offsetTop > 0 ? `${V.offsetTop}px` : "";
    if (open) requestAnimationFrame(show);
  };
  const soon = () => setTimeout(() => box.isConnected && fit(), 60);
  V.addEventListener("resize", fit);
  V.addEventListener("scroll", fit);
  box.addEventListener("focusin", soon);
  return () => {
    V.removeEventListener("resize", fit);
    V.removeEventListener("scroll", fit);
  };
}
