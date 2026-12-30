// A page still loading its code can't notice that the student went elsewhere.
// This runs first and remembers it, for the test page: a slow reload is only
// forgiven if they were looking at it all along (app/ui/test-sitting.tsx).
const SCRIPT = `(function () {
  function away() { window.__stemwiseAway = true; }
  function look() { if (document.hidden) away(); }
  look();
  document.addEventListener("visibilitychange", look);
  window.addEventListener("blur", away);
})();`;

export function EarlyAway() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}

/** Nothing else has been in front since this page began loading. */
export const lookedAtAllAlong = () => !document.hidden && !(window as { __stemwiseAway?: boolean }).__stemwiseAway;
