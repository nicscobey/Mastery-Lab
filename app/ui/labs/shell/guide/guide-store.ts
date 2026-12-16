import { advance, currentLine, enqueue, observe, resolve, restartAt, startGuide, type GuideState, type LabSnapshot, type Line, type Script } from "@/lib/labs/titration/guide";

// Holds the guide (lib/labs/titration/guide.ts) for the page: the lab reports
// each change with observe(), the panel moves on with next(). Each line's
// text is worked out once, when Salty starts saying it, so its numbers don't
// shift while it's on screen. `seq` counts lines said (and replays), so the
// panel and Salty know when to start a line afresh.

export type Said = { seq: number; line: Line; text: string };
export type GuideView = { guide: GuideState; said: Said | null };

export type GuideStore = ReturnType<typeof createGuideStore>;

export function createGuideStore(script: Script, start: LabSnapshot) {
  let snap = start;
  const first = currentLine(script, startGuide());
  let state: GuideView = { guide: startGuide(), said: first ? { seq: 1, line: first, text: resolve(first.text, snap) } : null };
  const listeners = new Set<() => void>();

  const set = (guide: GuideState, fresh: boolean) => {
    if (guide === state.guide) return;
    const before = currentLine(script, state.guide);
    const line = currentLine(script, guide);
    let said = state.said;
    if (line && (fresh || line !== before)) said = { seq: (said?.seq ?? 0) + 1, line, text: resolve(line.text, snap) };
    state = { guide, said };
    listeners.forEach((l) => l());
  };

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** The lab changed. */
    observe(s: LabSnapshot) {
      const before = snap;
      snap = s;
      set(observe(script, state.guide, s, before), false);
    },
    /** The student pressed Next. */
    next() {
      set(advance(script, state.guide, snap), true);
    },
    /** Reply now to something the student did (see enqueue), dropping any of `supersedes` not yet done. */
    say(lines: Line[], supersedes: readonly Line[] = []) {
      // Fresh: the same reply again (the same click again) is said again.
      set(enqueue(state.guide, lines, supersedes), lines.length > 0);
    },
    /** A trial started over: Salty goes back to `stepId`, with the lab as the restart left it (see restartAt). */
    restart(stepId: string, s: LabSnapshot, lines: Line[]) {
      snap = s;
      set(restartAt(script, state.guide, stepId, s, lines), true);
    },
    /** Back to a saved state (the test panel's rewind), with the lab as it was then. */
    restore(saved: GuideView, s: LabSnapshot) {
      snap = s;
      // A new seq, so the panel says the line afresh.
      state = { guide: saved.guide, said: saved.said ? { ...saved.said, seq: (state.said?.seq ?? 0) + 1 } : null };
      listeners.forEach((l) => l());
    },
    /** Say the current (or last) line again. */
    replay() {
      if (!state.said) return;
      state = { ...state, said: { ...state.said, seq: state.said.seq + 1 } };
      listeners.forEach((l) => l());
    },
  };
}
