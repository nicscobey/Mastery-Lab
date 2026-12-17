import { advance, currentLine, enqueue, observe, resolve, restartAt, resumeGuide, startGuide, type GuideState, type Line, type Script } from "@/lib/labs/core/guide";

// Holds the guide (lib/labs/core/guide.ts, with a lab's script) for the page: the lab reports
// each change with observe(), the panel moves on with next(). Each line's
// text is worked out once, when Salty starts saying it, so its numbers don't
// shift while it's on screen. `seq` counts lines said (and replays), so the
// panel and Salty know when to start a line afresh.

export type Said<S = unknown, T extends string = string> = { seq: number; line: Line<S, T>; text: string };
export type GuideView<S = unknown, T extends string = string, H extends string = string> = { guide: GuideState<S, T, H>; said: Said<S, T> | null };

export type GuideStore<S, T extends string = string, H extends string = string> = ReturnType<typeof createGuideStore<S, T, H>>;

export function createGuideStore<S, T extends string, H extends string>(script: Script<S, T, H>, start: S) {
  let snap = start;
  const first = currentLine(script, startGuide());
  let state: GuideView<S, T, H> = { guide: startGuide<S, T, H>(), said: first ? { seq: 1, line: first, text: resolve(first.text, snap) } : null };
  const listeners = new Set<() => void>();

  const set = (guide: GuideState<S, T, H>, fresh: boolean) => {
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
    observe(s: S) {
      const before = snap;
      snap = s;
      set(observe(script, state.guide, s, before), false);
    },
    /** The student pressed Next. */
    next() {
      set(advance(script, state.guide, snap), true);
    },
    /** Reply now to something the student did (see enqueue), dropping any of `supersedes` not yet done. */
    say(lines: Line<S, T>[], supersedes: readonly Line<S, T>[] = []) {
      // Fresh: the same reply again (the same click again) is said again.
      set(enqueue(state.guide, lines, supersedes), lines.length > 0);
    },
    /** A trial started over: Salty goes back to `stepId`, with the lab as the restart left it (see restartAt). */
    restart(stepId: string, s: S, lines: Line<S, T>[]) {
      snap = s;
      set(restartAt(script, state.guide, stepId, s, lines), true);
    },
    /** A run starts, comes back or jumps: `said` of the opening lines heard, with the lab as it is (see resumeGuide). */
    resume(s: S, said: number) {
      snap = s;
      set(resumeGuide(script, s, said), true);
    },
    /** Back to a saved state (the test panel's rewind), with the lab as it was then. */
    restore(saved: GuideView<S, T, H>, s: S) {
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
