// On a slow page, the boxes can be typed in before the page's code has loaded.
// React doesn't hear about that: the box shows the words, nothing is searched
// or saved, and the next time the page draws the box they're gone. This runs
// first, remembers what was typed, ticked or chosen that early, and once React
// has the box, gives it the change again as if it had just happened.
//
// React marks a box as its own a moment before it listens to it (about 10 ms,
// more on a slow computer), and a change just then can even be put back. So the
// first changes to a box are watched: if React didn't call the box's onChange,
// it's given again, and if it did, never (docs/review/early-ticks.md).
//
// It uses two of React's own marks on the page's elements (__reactProps$ and
// _valueTracker). If a new React renames them, it does nothing: boxes work as
// they did before, and e2e/85-early-typing fails.
const SCRIPT = `(function () {
  var early = new Map(), watched = new Map(), heard = new WeakSet(), timer = 0, giving = false, MARK = "\\u0000early";
  function keyOf(el) {
    return Object.keys(el).find(function (n) { return n.indexOf("__reactProps$") === 0; });
  }
  function isTick(el) { return el.type === "checkbox" || el.type === "radio"; }
  function now(el) { return isTick(el) ? el.checked : el.value; }
  // Where the box's props are, or will be: React gives the page itself a mark with the same ending.
  function placeOf(el) {
    var page = Object.keys(document).find(function (n) { return n.indexOf("__reactContainer$") === 0; });
    return keyOf(el) || (page && page.replace("Container", "Props"));
  }
  // While a change goes by, React gets the box's props with an onChange that tells when it's called. That change
  // can make React take the box over, and put its own props there: those are changed in the same way.
  function listen(el, w) {
    var key = placeOf(el), had = Object.prototype.hasOwnProperty.call(el, key), copy;
    if (!key || w.key) return;
    function put(real) {
      w.real = copy = real;
      w.deaf = !!real && !real.onChange && !real.onInput;
      if (!real || w.deaf) return;
      copy = Object.assign({}, real);
      ["onChange", "onInput"].forEach(function (on) {
        if (typeof real[on] === "function") copy[on] = function (e) { w.heard = true; return real[on](e); };
      });
    }
    put(el[key]);
    w.key = key; w.had = had;
    Object.defineProperty(el, key, { configurable: true, enumerable: true, get: function () { return copy; }, set: put });
  }
  function done(el, w) {
    if (w.key) {
      delete el[w.key];
      if (w.had || w.real) el[w.key] = w.real;
    }
    if (w.heard || w.deaf) heard.add(el);
    return !!(w.heard || w.deaf);
  }
  function keep(el, value) {
    // Last in line: of several choices, the last one made is given last.
    early.delete(el);
    early.set(el, { value: value, tries: 0, waits: 0 });
    timer = timer || setInterval(look, 50);
  }
  function ours(el) { return !giving && el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); }
  // The first change to a box, before React hears it. Looked at once it's over.
  function watch(el) {
    var w = watched.get(el);
    if (!w) {
      watched.set(el, w = {});
      setTimeout(function () {
        watched.delete(el);
        if (done(el, w)) early.delete(el);
        else { keep(el, w.value); look(); }
      });
    }
    w.value = now(el);
    listen(el, w);
  }
  // React listens to a tick's click, not its change. And there's no change at all if the tick was put back meanwhile.
  function click(e) {
    var el = e.target;
    if (ours(el) && el.tagName === "INPUT" && isTick(el) && placeOf(el) && !heard.has(el)) watch(el);
  }
  function note(e) {
    var el = e.target;
    if (!ours(el)) return;
    // For a page that listens around its boxes, and starts late (write-on-handout.tsx).
    el.changedEarly = now(el);
    if (heard.has(el)) return;
    if (isTick(el) && watched.has(el)) return;
    if (!placeOf(el)) return keep(el, now(el));
    watch(el);
  }
  // Fires a change, and says whether React heard it.
  function tell(el, fire) {
    var w = {};
    listen(el, w);
    fire();
    return done(el, w);
  }
  // True once React has heard (or there is nothing for it to hear).
  function give(el, was) {
    var key = keyOf(el), props = key && el[key], t = el._valueTracker, value = was.value, ok;
    if (!el.isConnected) return true;
    // Not React's yet, or never: some boxes come as they are.
    if (!props) return !!placeOf(el) && ++was.waits > 1200;
    if (!props.onChange && !props.onInput) return true;
    if (++was.tries > 200) return true;
    if (el.tagName === "SELECT" || el.type === "file") {
      if (el.type !== "file" && !el.multiple) {
        if (props.value != null && String(props.value) === value) return true;
        el.value = value;
      }
      return tell(el, function () { el.dispatchEvent(new Event("change", { bubbles: true })); });
    }
    if (!t) return false;
    if (isTick(el)) {
      if (props.checked === value) return true;
      el.checked = !value;
      ok = tell(el, function () { el.click(); });
      if (!ok) el.checked = value;
      return ok;
    }
    if (props.value != null && String(props.value) === value) return true;
    if (el.value !== value) el.value = value;
    t.setValue(MARK);
    ok = tell(el, function () { el.dispatchEvent(new Event("input", { bubbles: true })); });
    if (!ok && el.value !== value) el.value = value;
    return ok;
  }
  function look() {
    giving = true;
    early.forEach(function (was, el) {
      // Something newer is going by: looked at once it's over.
      if (watched.has(el)) return;
      try { if (give(el, was)) early.delete(el); } catch (x) { early.delete(el); }
    });
    giving = false;
    if (early.size === 0) { clearInterval(timer); timer = 0; }
  }
  document.addEventListener("click", click, true);
  document.addEventListener("input", note, true);
  document.addEventListener("change", note, true);
})();`;

export function EarlyTyping() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
