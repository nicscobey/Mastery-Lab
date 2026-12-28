// On a slow page, the boxes can be typed in before the page's code has loaded.
// React doesn't hear about that: the box shows the words, nothing is searched
// or saved, and the next time the page draws the box they're gone. This runs
// first, remembers what was typed, ticked or chosen that early, and once React
// has the box, gives it the change again as if it had just happened.
//
// It reads two of React's own marks on the page's elements (__reactProps$ and
// _valueTracker). If a new React renames them, it does nothing: boxes work as
// they did before, and e2e/85-early-typing fails.
const SCRIPT = `(function () {
  var early = new Map(), timer = 0, giving = false, MARK = "\\u0000early";
  function propsOf(el) {
    var k = Object.keys(el).find(function (n) { return n.indexOf("__reactProps$") === 0; });
    return k && el[k];
  }
  function isTick(el) { return el.type === "checkbox" || el.type === "radio"; }
  function now(el) { return isTick(el) ? el.checked : el.value; }
  function note(e) {
    var el = e.target;
    if (giving || !el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if (propsOf(el) && !early.has(el)) return;
    early.set(el, { value: now(el), turns: 0 });
    timer = timer || setInterval(look, 50);
  }
  // True once React has heard (or there is nothing for it to hear).
  function give(el, was) {
    var props = propsOf(el), t = el._valueTracker, value = was.value;
    if (!el.isConnected) return true;
    if (!props) return false;
    if (!props.onChange && !props.onInput) return true;
    if (el.tagName === "SELECT" || el.type === "file") {
      // These have no mark to tell that React is listening: a moment more.
      if (++was.turns < 6) return false;
      if (el.type !== "file" && !el.multiple) {
        if (props.value != null && String(props.value) === value) return true;
        el.value = value;
      }
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    if (!t) return false;
    if (isTick(el)) {
      if (props.checked === value) return true;
      el.checked = !value;
      el.click();
      if (t.getValue() === String(value)) return true;
      el.checked = value;
      return false;
    }
    if (props.value != null && String(props.value) === value) return true;
    if (el.value !== value) el.value = value;
    t.setValue(MARK);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return t.getValue() !== MARK;
  }
  function look() {
    giving = true;
    early.forEach(function (was, el) {
      try { if (give(el, was)) early.delete(el); } catch (x) { early.delete(el); }
    });
    giving = false;
    if (early.size === 0) { clearInterval(timer); timer = 0; }
  }
  document.addEventListener("input", note, true);
  document.addEventListener("change", note, true);
})();`;

export function EarlyTyping() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
