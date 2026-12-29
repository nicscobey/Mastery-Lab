"use client";

import { useEffect } from "react";

// Menus (docs/ux-principles.md §11): a white box of 44px rows. The look is in
// app/look.css: "menu menu-sheet paper" on the box, "menu-item" on each row.
// On a phone held upright the box comes up from the bottom of the screen.

/** A row's words: its name and, under it, a small second line. */
export function MenuWords({ icon, label, hint }: { icon?: React.ReactNode; label: React.ReactNode; hint?: string | null }) {
  return (
    <>
      {icon}
      <span className="min-w-0">
        {label}
        {hint && (
          <span className="block text-xs text-slate-500">
            <span className="sr-only"> · </span>
            <span className="block first-letter:uppercase">{hint}</span>
          </span>
        )}
      </span>
    </>
  );
}

/** The line before a menu's delete row. */
export function MenuLine() {
  return <div role="separator" className="my-1.5 border-t-[1.5px] border-slate-200" />;
}

/** True for a click on the dark page around a menu that came up from the bottom (it belongs to the menu's own box). */
export function onDarkPage(e: { target: EventTarget | null; clientX: number; clientY: number }, menu: Element) {
  if (e.target !== menu) return false;
  const r = menu.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/**
 * True when the keyboard moved on to something outside `e.currentTarget`, so a menu there should close. Not when
 * nothing has the focus next, or something around the menu does: in Safari a press on a link in the menu does that
 * before the press counts, and a menu that closed then would swallow it. A press elsewhere closes a menu by itself.
 */
export function movedOn(e: React.FocusEvent) {
  const next = e.relatedTarget;
  return next !== null && !e.currentTarget.contains(next) && !next.contains(e.currentTarget);
}

/** Closes an open <details> menu on a click elsewhere, or with Escape (once, for the whole site). */
export function MenuCloser() {
  useEffect(() => {
    const open = () => [...document.querySelectorAll<HTMLDetailsElement>("details[open]:has(> .menu)")];
    const click = (e: MouseEvent) => {
      for (const d of open()) {
        if (!d.contains(e.target as Node) || onDarkPage(e, d.querySelector(":scope > .menu")!)) d.open = false;
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      for (const d of open()) {
        if (!d.contains(document.activeElement)) continue;
        d.open = false;
        d.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return null;
}
