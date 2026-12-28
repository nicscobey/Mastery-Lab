"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { newsChanged } from "@/app/ui/news/use-news";
import { useToast } from "@/app/ui/toast";
import type { AttentionRow, Words } from "@/lib/home-items";
import { dismissItem, dismissStudent, putBack, type DismissResult } from "@/lib/home-actions";

// The one Dismiss on Home (docs/home-news-design.md §3): it takes the row off
// until something about it changes, and can be undone.

const COMES_BACK = "Dismissed. It comes back if something changes.";

/** Keeps the keyboard's place: the row goes, so its panel's title is next. */
export function focusPanel(from: HTMLElement | null) {
  const title = from?.closest("section")?.querySelector<HTMLElement>("h2") ?? document.querySelector<HTMLElement>("h1");
  if (!title) return;
  title.tabIndex = -1;
  title.style.outline = "none";
  title.focus({ preventScroll: true });
}

export function DismissButton({
  name,
  action,
  undo,
  message = COMES_BACK,
  small = true,
  label = "Dismiss",
}: {
  /** What it dismisses, for a screen reader: "Dismiss Ana Ruiz". */
  name: string;
  action: () => Promise<DismissResult>;
  undo: (id: string) => Promise<{ error?: string }>;
  message?: string;
  small?: boolean;
  /** "Put back", for the other way round. */
  label?: string;
}) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <button
        type="button"
        className={`btn btn-plain ${small ? "btn-small" : ""}`}
        aria-label={label === "Dismiss" ? `Dismiss ${name}` : `Put ${name} back`}
        disabled={pending}
        aria-busy={pending}
        onClick={(e) => {
          const button = e.currentTarget;
          setError(null);
          start(async () => {
            const r = await action().catch((): DismissResult => ({ error: "Couldn't dismiss it. Check your connection and try again." }));
            if (r.error !== undefined) {
              setError(r.error);
              return;
            }
            focusPanel(button);
            newsChanged();
            toast({ message, undo: () => undo(r.id).finally(newsChanged) });
          });
        }}
      >
        {label}
      </button>
      {error && (
        <span role="alert" className="max-w-56 text-right text-sm text-red-800">
          {error}
        </span>
      )}
    </span>
  );
}

export function DismissItem({ kind, id, name, small }: { kind: "grading" | "score" | "practice" | "observed"; id: string; name: string; small?: boolean }) {
  return <DismissButton name={name} small={small} action={() => dismissItem(kind, id)} undo={putBack} />;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const said = (why: Words[]) => why.map((w) => w.map((p) => (typeof p === "string" ? p : day(p.day))).join("")).join(" · ");

export function DismissStudent({ row }: { row: AttentionRow }) {
  const { group, key, studentId, name, where, href, targets } = row;
  return <DismissButton name={name} action={() => dismissStudent({ group, key, studentId, name, where, href, targets, why: said(row.why) })} undo={putBack} />;
}

export function PutBackButton({ id, name }: { id: string; name: string }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-small btn-plain shrink-0"
      aria-label={`Put ${name} back`}
      disabled={pending}
      aria-busy={pending}
      onClick={(e) => {
        const button = e.currentTarget;
        start(async () => {
          const r = await putBack(id).catch(() => ({ error: "Couldn't put it back. Check your connection and try again." }));
          if (!r.error) {
            focusPanel(button);
            newsChanged();
          }
          toast({ message: r.error ?? `${name} is back on Home.` });
        });
      }}
    >
      Put back
    </button>
  );
}
