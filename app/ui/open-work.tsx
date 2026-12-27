"use client";

import { createContext, useContext, useEffect } from "react";
import type { FileMap } from "@/lib/rich-render";
import { rowTag, sameValue, type ChangeLine, type HeldEdit } from "@/lib/open-work";

// How a field on open work holds its change instead of saving it
// (docs/ux-principles.md §5). The page's <SaveChanges> (app/ui/save-changes.tsx)
// provides this; a page without it (a class's settings, say) saves as it goes.

export type OpenWork = {
  /** Students can open the work (or edits made while they could are waiting): changes wait for Save changes. */
  holding: boolean;
  edits: HeldEdit[];
  /** Save changes is on its way. */
  saving: boolean;
  /** Puts one field's waiting change in (null: it's back to what students see). */
  put: (key: string, edit: HeldEdit | null) => void;
  /** What fields saved since the server's page, so Cancel goes back to that. */
  since: Record<string, unknown>;
  savedSince: (key: string, value: unknown) => void;
  /** Something else on the page changed the work by itself (Replace the video): not another window's doing. */
  touched: () => void;
  /** Start the fields over (they read their waiting change, or what's saved). */
  startOver: () => void;
  /** Asks about unsaved changes before leaving. True: go ahead. */
  askToLeave: () => Promise<boolean>;
  /** What outlives starting over: the open tab, an offer still on screen. */
  remember: (key: string, next: (was: unknown) => unknown) => void;
  remembered: Record<string, unknown>;
  /** The pictures and files in kept edits. */
  files: FileMap;
};

export const OpenWorkContext = createContext<OpenWork | null>(null);

/** Null on a page where nothing is ever held. */
export const useOpenWork = () => useContext(OpenWorkContext);

export type FieldSpec<V> = {
  /** The field's own name on its page. */
  key: string;
  /** What saves it (lib/open-work-actions.ts). */
  op: string;
  /** The value from the server. */
  saved: V;
  /** The value as `op` takes it, and back. */
  send: (value: V) => unknown;
  read: (sent: unknown) => V;
  /** How the change reads in See changes. */
  lines: (was: V, now: V) => ChangeLine[];
  /** It's several things in one (a list): what another window changed in it stays (lib/open-work-actions.ts). */
  parts?: boolean;
};

export type Hold<V> = {
  /** What the field starts with: its waiting change, or what's saved. */
  start: V;
  /** What students see now. */
  base: V;
  edit: HeldEdit | undefined;
  /** Holds the change. False: nothing is held here, so save it. `shown`: what it was made on, if the page may be behind `base`. */
  put: (value: V, shown?: V) => boolean;
  /** It saved by itself. */
  saved: (value: V) => void;
  /** Its waiting change isn't what it says any more: puts that right. */
  settle: (() => void) | null;
};

/** One field's part in it. Not a hook, so a page can make several from one `useOpenWork()`. */
export function holdFor<V>(work: OpenWork | null, spec: FieldSpec<V>): Hold<V> {
  const base = work && spec.key in work.since ? spec.read(work.since[spec.key]) : spec.saved;
  const edit = work?.edits.find((e) => e.key === spec.key);
  /** It's saved already: a save went through and only its answer was lost. */
  const landed = edit !== undefined && !work?.saving && !edit.recount && sameValue(edit.value, spec.send(base));
  const hold: Omit<Hold<V>, "settle"> = {
    start: edit ? spec.read(edit.value) : base,
    base,
    edit,
    put: (value, shown = base) => {
      if (!work?.holding) return false;
      const sent = spec.send(value);
      // Every change since the first counts from what that one was made on.
      const from = !spec.parts ? base : edit ? (edit.was === undefined ? base : spec.read(edit.was)) : shown;
      const known = spec.parts && !(edit && edit.was === undefined) && { was: spec.send(from) };
      work.put(spec.key, sameValue(sent, spec.send(from)) ? null : { key: spec.key, op: spec.op, value: sent, ...known, lines: spec.lines(from, value) });
      return true;
    },
    saved: (value) => work?.savedSince(spec.key, spec.send(value)),
  };
  // Changed again while it saved: only what's new since then is still a change.
  const settle = landed ? () => work?.put(spec.key, null) : edit?.recount ? () => void hold.put(hold.start) : null;
  return { ...hold, settle };
}

/** For fields made with holdFor: puts their waiting changes right after a save. */
export function useSettled(holds: { settle: (() => void) | null }[]) {
  useEffect(() => {
    for (const hold of holds) hold.settle?.();
  });
}

export function useHold<V>(spec: FieldSpec<V>): Hold<V> {
  const hold = holdFor(useOpenWork(), spec);
  useSettled([hold]);
  return hold;
}

/** One database setting: `text` is how its value reads. */
export function settingSpec<V>(setting: string, label: string, saved: V, text: (value: V) => string): FieldSpec<V> {
  return {
    key: `settings.${setting}`,
    op: "settings",
    saved,
    send: (v) => ({ [setting]: v }),
    read: (sent) => (sent as Record<string, V>)[setting],
    lines: (was, now) => [{ label, was: text(was), now: text(now) }],
  };
}

/** A field saved by its own function, with the value sent as it is. */
export function plainSpec<V>(op: string, label: string, saved: V, text: (value: V) => string): FieldSpec<V> {
  return { key: op, op, saved, send: (v) => v, read: (sent) => sent as V, lines: (was, now) => [{ label, was: text(was), now: text(now) }] };
}

export const onOff = (value: boolean) => (value ? "On" : "Off");

/** "Changed" or "New" on a row whose change is waiting. */
export function ChangeTag({ edit, id }: { edit: HeldEdit | undefined; id: string }) {
  const tag = rowTag(edit, id);
  return tag ? (
    <span className="change-tag" data-testid="change-tag">
      {tag}
    </span>
  ) : null;
}
