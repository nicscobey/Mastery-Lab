// Clicking into a video or activity on the page (a frame STEMwise drew, in
// ".embed") makes the browser say the window lost focus, the same as clicking
// another app. The student hasn't left, so practice, quizzes and tests ask
// here first. While the frame has the focus the window can't say when the
// student really goes elsewhere, so the page's own focus is checked instead.

const CHECK_EVERY = 500;

/** The keyboard and mouse are in one of the page's own videos or activities. */
const inEmbed = () => document.activeElement instanceof HTMLIFrameElement && document.activeElement.closest(".embed") !== null;

export function createEmbedFocus({ onLeave, onBack }: { onLeave: () => void; onBack: () => void }) {
  let first: number | null = null;
  let timer: number | null = null;
  const stop = () => {
    if (first !== null) window.clearTimeout(first);
    if (timer !== null) window.clearInterval(timer);
    first = timer = null;
  };
  const watch = () => {
    let away = false;
    timer = window.setInterval(() => {
      if (!inEmbed()) return stop();
      const here = document.hasFocus();
      if (here === !away) return;
      away = !here;
      if (away) onLeave();
      else onBack();
    }, CHECK_EVERY);
  };
  return {
    /** The window lost focus. */
    blurred() {
      stop();
      // The browser moves the focus into the frame just after it says so.
      first = window.setTimeout(() => {
        first = null;
        if (inEmbed() && document.hasFocus()) watch();
        else onLeave();
      }, 0);
    },
    /** The window has it again. */
    focused: stop,
    dispose: stop,
  };
}
