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
type PickState = { hovered: string | null; focused: string | null; held: string | null };
type Carry = { id: string; name: string; places: Record<string, PickItem> };

export function createPickStore() {
  let state: PickState = { hovered: null, focused: null, held: null };
  let items: Record<string, PickItem> = {};
  let carry: Carry | null = null;
  let labels = "";
  const objects = new Map<string, THREE.Object3D>();
  const onScreen = new Set<string>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  const set = (patch: Partial<PickState>) => {
    const next = { ...state, ...patch };
    if (next.hovered === state.hovered && next.focused === state.focused && next.held === state.held) return;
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
    hover: (id: string) => set({ hovered: id }),
    unhover: (id: string) => {
      if (state.hovered === id) set({ hovered: null });
    },
    focus: (id: string | null) => set({ focused: id }),
    activate: (id: string) => item(id)?.activate(),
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
