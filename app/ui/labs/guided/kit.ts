import type * as THREE from "three";
import type { Bench, Rules, Say, Step } from "@/lib/labs/guided/engine";
import type { Briefing } from "@/lib/labs/core/guide";
import type { PickItem } from "../shell/pick";

// What a lab brings to the shared guided page (guided-lab.tsx): its steps and
// rules, its bench in 3D, its buttons, its card pictures and its notebook.
// The room, camera, Salty, cards, report and saving are the page's.

export type View = "overview" | "viewer" | "computer";

/** The bench as the lab's own pieces see it. */
export type BenchApi<S, N, C, P extends string> = {
  bench: Bench<S>;
  /** The step Salty is on, while it's the student's turn. */
  active: Step<S, N, C, P> | undefined;
  /** What that step is waiting for. */
  need: N | null;
  guided: boolean;
  /** Look, but don't change anything. */
  locked: boolean;
  /** Displays that are switched off. */
  off: readonly string[];
};

/** Somewhere Salty can point, and how the marker sits on it. */
export type Target = { at: THREE.Vector3; /** The marker's height over the bench, and its ring's size. */ top?: number; ring?: number };

/** The camera on a phone: how much nearer than usual, and how far (meters) the bench is moved up the screen. */
export type PhoneView = { closer: number; up: number };

export type Rows = { head: string[]; rows: string[][] };
export type NotebookTab<S> = { id: string; name: string; page: (b: Bench<S>) => React.ReactNode };
export type Word = { after: string; word: string; means: string };

export type LabKit<S, A extends { type: string }, R extends string, N, C, P extends string> = {
  title: string;
  /** Under the free play button. */
  freeHint: string;
  /** On screen in free play. */
  freeTip: string;
  briefing: Briefing;
  opening: readonly Say[];
  parts: readonly { id: P; name: string }[];
  makeSteps: (seed: number) => Step<S, N, C, P>[];
  rules: Rules<S, A, R, N>;
  freeStart: S;
  viewerName: string;
  phone?: PhoneView;
  /** The first rows of the controls list. */
  controls: [string, string][];
  /** Everything clickable on the bench now. */
  picks: (api: BenchApi<S, N, C, P>, act: (a: A) => void) => Record<string, PickItem>;
  targets: (api: BenchApi<S, N, C, P>) => Record<string, Target>;
  /** The thing to use next. */
  next: (api: BenchApi<S, N, C, P>) => string | null;
  /** `act` and `on` are for things worked by hand: do something on the bench (did it happen?), and whether the lab has started. */
  Scene: React.ComponentType<{ api: BenchApi<S, N, C, P>; act: (a: A) => boolean; on: boolean }>;
  /** At the hologram table (docs/labs/hologram-table.md): the standard for what can't be seen. Scene draws a HologramTable. */
  hologram?: {
    /** What its displays say: on a phone the card covers them, so they're over the buttons too. */
    displays: (stage: S, off: readonly string[]) => readonly { title: string; value: string | null }[];
  };
  /** `also`: the page's own "Look closer", for a kit that has room for it in a row of its own. */
  Buttons: React.ComponentType<{ api: BenchApi<S, N, C, P>; act: (a: A) => void; also?: React.ReactNode }>;
  /** The kit's buttons place `also` themselves, so the panel is shorter. */
  placesAlso?: boolean;
  /** Whether there's a button to show at all. */
  hasButtons: (api: BenchApi<S, N, C, P>) => boolean;
  Figure: React.ComponentType<{ card: C; bench: Bench<S> }>;
  /** Free play on a phone: no card, so the viewer shows (the buttons say enough). */
  freeCardHidden?: boolean;
  freeFacts: (stage: S) => { title: string; lines: string[]; card?: C };
  /** The displays, read aloud. */
  describe: (stage: S, off: readonly string[]) => string;
  notebook: {
    tabs: readonly NotebookTab<S>[];
    /** The tab it opens on. */
    first: (b: Bench<S>) => string;
    /** How many things are written down. */
    count: (b: Bench<S>) => number;
    /** The newest table, for the room's computer. */
    latest: (b: Bench<S>) => { title: string; table: Rows; empty: string };
  };
};
