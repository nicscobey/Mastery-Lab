"use client";

import { useEffect, useState } from "react";

// Saves as the teacher works (docs/review/grader.md): each thing (a mark, the
// score) saves under its own key; a newer change to the same key replaces
// one not sent yet; a failed save is tried again every few seconds until it
// works. Nothing waits for a save.

export type SaveState = { kind: "saved" } | { kind: "saving" } | { kind: "error"; message: string };

/** A save that was answered with a problem to show. Anything else that goes wrong is the connection. */
export class SaveProblem extends Error {}

type Job = { run: () => Promise<void>; timer: ReturnType<typeof setTimeout> | null };

class Saver {
  private jobs = new Map<string, Job>();
  private running = new Set<string>();
  private failed = new Map<string, string>();
  constructor(private report: (s: SaveState) => void) {}

  get busy() {
    return this.jobs.size > 0 || this.running.size > 0;
  }

  private refresh() {
    if (this.failed.size) this.report({ kind: "error", message: [...this.failed.values()][0] });
    else if (this.busy) this.report({ kind: "saving" });
    else this.report({ kind: "saved" });
  }

  private start(key: string) {
    if (this.running.has(key)) return; // it runs again when the current one ends
    const job = this.jobs.get(key);
    if (!job) return;
    this.jobs.delete(key);
    this.running.add(key);
    this.refresh();
    job.run().then(
      () => {
        this.failed.delete(key);
        this.running.delete(key);
        if (this.jobs.has(key) && !this.jobs.get(key)!.timer) this.start(key);
        this.refresh();
      },
      (e: unknown) => {
        this.running.delete(key);
        this.failed.set(key, e instanceof SaveProblem ? e.message : "Couldn't save. Check your connection; trying again.");
        // Try again later, unless a newer change came in meanwhile.
        const again = this.jobs.get(key) ?? { run: job.run, timer: null };
        this.jobs.set(key, again);
        if (again.timer) clearTimeout(again.timer);
        again.timer = setTimeout(() => {
          again.timer = null;
          this.start(key);
        }, 3000);
        this.refresh();
      },
    );
  }

  /** Saves after `delay` ms (0: now), replacing a waiting save of the same thing. */
  save(key: string, run: () => Promise<void>, delay = 0) {
    const had = this.jobs.get(key);
    if (had?.timer) clearTimeout(had.timer);
    const job: Job = { run, timer: null };
    this.jobs.set(key, job);
    if (delay > 0) {
      job.timer = setTimeout(() => {
        job.timer = null;
        this.start(key);
      }, delay);
      this.refresh();
    } else {
      this.start(key);
    }
  }

  /** Sends every waiting save now (before switching students or leaving). */
  flush() {
    for (const [key, job] of [...this.jobs]) {
      if (job.timer) {
        clearTimeout(job.timer);
        job.timer = null;
        this.start(key);
      }
    }
  }

  /** Sends every waiting save now and waits for them: true once all are saved, false if one fails or it takes over `ms`. */
  async settled(ms = 10_000): Promise<boolean> {
    this.flush();
    const until = Date.now() + ms;
    while (this.busy && this.failed.size === 0 && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return !this.busy && this.failed.size === 0;
  }
}

export function useSaver() {
  const [state, setState] = useState<SaveState>({ kind: "saved" });
  const [saver] = useState(() => new Saver(setState));

  // Warn before closing the tab with unsaved work.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saver.busy) {
        saver.flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saver]);

  return { state, saver };
}
