import type * as THREE from "three";

// The store behind the lab's clickable things (pick.tsx): what each is
// called and does, which one is hovered or has the keyboard's focus, and
// what the student is carrying. Plain data, no React, so it can be tested.
//
// Pick up, then place (docs/labs/unified-lab-ux.md): when something could go
// to more than one place, the first click picks it up (pickUp) and only the
// places it can go are clickable, glowing; the second click puts it there.
// Clicking it again puts it back.

export type PickItem = { label: string; activate: () => void };
type PickState = {
  hovered: string | null;
  focused: string | null;
  held: string | null;
  /** The hovered thing was just clicked: its label and glow are over with until the pointer moves. */
  hushed: boolean;
  /** The hand is doing something (use-actions.ts): no label over it. */
  busy: boolean;
};
type Carry = { id: string; name: string; places: Record<string, PickItem> };

export function createPickStore() {
  let state: PickState = { hovered: null, focused: null, held: null, hushed: false, busy: false };
  let items: Record<string, PickItem> = {};
  let carry: Carry | null = null;
  let labels = "";
  const objects = new Map<string, THREE.Object3D>();
  const onScreen = new Set<string>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  const set = (patch: Partial<PickState>) => {
    const next = { ...state, ...patch };
    if ((Object.keys(next) as (keyof PickState)[]).every((k) => next[k] === state[k])) return;
    state = next;
    notify();
  };
  const putDown = () => {
    carry = null;
    set({ held: null });
  };
  /** What clicking `id` does now: while carrying, only the places (and the thing itself, to put it back). */
  const item = (id: string): PickItem | undefined => {
    if (!carry) return items[id];
    if (id === carry.id) return { label: `Put ${carry.name} back`, activate: putDown };
    const place = carry.places[id];
    return (
      place && {
        label: place.label,
        activate: () => {
          putDown();
          place.activate();
        },
      }
    );
  };
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** What each object is called and does, in Tab order (only those available now). */
    setItems(next: Record<string, PickItem>) {
      items = next;
      const now = Object.entries(next)
        .map(([id, i]) => `${id}=${i.label}`)
        .join("|");
      if (now === labels) return;
      labels = now;
      // A label changed (the radio's channel), or an object came or went.
      if (state.focused && !item(state.focused)) state = { ...state, focused: null };
      notify();
    },
    item,
    /**
     * Picks up `id` (called `name`: "the beaker", "sample 3", as in "Put the beaker back"): until it's
     * placed, only `places` can be clicked, each with what putting it there does.
     */
    pickUp(id: string, name: string, places: Record<string, PickItem>) {
      carry = { id, name, places };
      state = { ...state, focused: state.focused && item(state.focused) ? state.focused : null };
      set({ held: id });
      notify();
    },
    /** Puts back whatever's carried (a jump, a restart, leaving the lab). */
    putDown,
    /** A place the carried thing can go (it glows until it's placed). */
    isPlace: (id: string) => carry !== null && id in carry.places,
    /** The pointer is over it, or moved on it. */
    hover: (id: string) => set({ hovered: id, hushed: false }),
    /** The hovered thing that shows it (its glow and label), if any: not just after a click, until the pointer moves. */
    pointed: () => (state.hushed ? null : state.hovered),
    /** Whose label shows: none for the pointer while the hand works; the keyboard's focus always has its own. */
    labelled: () => (state.busy || state.hushed ? null : state.hovered) ?? state.focused,
    setBusy: (busy: boolean) => set({ busy }),
    unhover: (id: string) => {
      if (state.hovered === id) set({ hovered: null });
    },
    focus: (id: string | null) => set({ focused: id }),
    activate(id: string) {
      const i = item(id);
      if (!i) return;
      if (id === state.hovered) set({ hushed: true });
      i.activate();
      // Picked up: its label says how to put it back.
      if (carry?.id === id) set({ hushed: false });
    },
    register(id: string, object: THREE.Object3D) {
      objects.set(id, object);
      return () => {
        if (objects.get(id) === object) objects.delete(id);
      };
    },
    /** The object's gone (put on, or out of the lab): no longer hovered or focused. */
    release(id: string) {
      if (state.hovered === id && typeof document !== "undefined") document.body.style.cursor = "";
      set({ hovered: state.hovered === id ? null : state.hovered, focused: state.focused === id ? null : state.focused });
    },
    objects,
    onScreen,
    /** What Tab moves through: clickable now, in the lab, and in view. */
    tabbable: () => (carry ? [carry.id, ...Object.keys(carry.places)] : Object.keys(items)).filter((id) => objects.has(id) && onScreen.has(id)),
  };
}

export type PickStore = ReturnType<typeof createPickStore>;

/** One lab per page, so one store. */
export const picks = createPickStore();
