"use client";

import { useSyncExternalStore } from "react";
import type { HelpKind } from "@/lib/help";

// Opening Help from somewhere else on the page: a page that didn't load, a
// line in the News list, the phone's menu. The menu's button and the phone
// bar's each listen; the one for this screen's size answers.

export type HelpView = "start" | "mine" | HelpKind;
type Listener = (view: HelpView) => void;

const listeners = new Set<Listener>();
const changed = new Set<() => void>();

export function onOpenHelp(listener: Listener) {
  listeners.add(listener);
  changed.forEach((f) => f());
  return () => {
    listeners.delete(listener);
    changed.forEach((f) => f());
  };
}

export const openHelp = (view: HelpView = "start") => listeners.forEach((f) => f(view));

/** Whether this page has Help (signing in and printing don't). */
export const useHasHelp = () =>
  useSyncExternalStore(
    (f) => {
      changed.add(f);
      return () => {
        changed.delete(f);
      };
    },
    () => listeners.size > 0,
    () => false,
  );
