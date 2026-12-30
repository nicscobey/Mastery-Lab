"use client";

import { KeptPage } from "@/app/ui/kept-page";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { SavedCheck, SaveStatusProvider, useAutosave } from "@/app/ui/save-status";
import { SomeoneElse } from "@/app/ui/someone-else";
import type { Writing } from "@/lib/made-notes";
import { saveMyWriting } from "@/lib/notes-actions";

// A student fills in notes' handout on screen (docs/made-notes-design.md).
// The handout comes from the server with its boxes; this only listens to
// them, and saves a slide's as they're typed.

/** Typed since this tab opened, by student and slide: going back to a page the browser kept must not bring back older words. */
const typed = new Map<string, Writing[string]>();

const boxesOf = (row: Element) => [...row.querySelectorAll<HTMLInputElement>("[data-fill-box]")];
const answerOf = (row: Element) => row.querySelector<HTMLTextAreaElement>("[data-written]");

/**
 * Typed in before this page's code was there to hear it: app/ui/early-typing.tsx
 * leaves the words on the box. They go back in it, since React puts a long
 * answer's saved words back as the page starts.
 */
function typedEarly(row: Element): boolean {
  const boxes = [...boxesOf(row), answerOf(row)].filter((box) => box && "changedEarly" in box) as ((HTMLInputElement | HTMLTextAreaElement) & { changedEarly: string })[];
  for (const box of boxes) if (box.value !== box.changedEarly) box.value = box.changedEarly;
  return boxes.length > 0;
}

type Props = { noteId: string; /** Whose words: a tab can change hands. */ me: string; children: ReactNode };

/** Reloading or closing the page asks first while something typed isn't saved. Each student's page has its own boxes. */
export function WriteOnHandout(props: Props) {
  return (
    <KeptPage me={props.me}>
      <SaveStatusProvider>
        <Boxes {...props} />
      </SaveStatusProvider>
    </KeptPage>
  );
}

function Boxes({ noteId, me, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  /** Slides changed and not saved yet. */
  const waiting = useRef<Writing>({});
  const [swapped, setSwapped] = useState(false);
  /** Refused by the check of who is signed in. */
  const [notMine, setNotMine] = useState(false);
  const router = useRouter();
  const send = useCallback(
    async (changed: Writing) => {
      const r = await saveMyWriting(noteId, changed, me);
      setNotMine(r.someoneElse === true);
      if (!r.error) setSwapped(r.swapped === true);
      if (!r.error) for (const [id, w] of Object.entries(changed)) if (waiting.current[id] === w) delete waiting.current[id];
      return r;
    },
    [noteId, me],
  );
  const save = useAutosave(send, { delay: 1_000 });

  /** Keeps what a slide's boxes say, to save. */
  const keep = useCallback(
    (row: Element) => {
      const id = row.getAttribute("data-slide")!;
      const w = { fills: boxesOf(row).map((b) => b.value), written: answerOf(row)?.value ?? "" };
      typed.set(`${me} ${id}`, w);
      waiting.current[id] = w;
    },
    [me],
  );

  useLayoutEffect(() => {
    for (const row of root.current?.querySelectorAll("[data-slide]") ?? []) {
      const w = typed.get(`${me} ${row.getAttribute("data-slide")}`);
      if (!w) {
        if (typedEarly(row)) keep(row);
        continue;
      }
      boxesOf(row).forEach((box, i) => (box.value = w.fills[i] ?? ""));
      const answer = answerOf(row);
      if (answer) answer.value = w.written;
    }
  }, [me, keep]);
  const { schedule } = save;
  useEffect(() => {
    if (Object.keys(waiting.current).length) schedule({ ...waiting.current });
  }, [schedule]);

  const changed = (e: { target: EventTarget }) => {
    const row = e.target instanceof Element ? e.target.closest("[data-slide]") : null;
    if (!row) return;
    keep(row);
    save.schedule({ ...waiting.current });
  };
  return (
    <div ref={root} onInput={changed} onBlur={() => save.saveNow()} className="space-y-2" data-testid="write-on-handout">
      <p className="text-sm text-slate-600">
        Type on the lines. It saves by itself, only you can see it, and it isn’t graded. <SavedCheck state={save.state} error={save.error} />
      </p>
      {notMine && <SomeoneElse so="what’s typed here isn’t being saved" then="press Try again" mine="handout" onTryAgain={() => save.saveNow()} testId="handout-someone-else" />}
      {swapped && (
        <Message kind="warn" role="alert" testId="handout-swapped">
          <p className="font-semibold">Your teacher has put a new handout in place of this one.</p>
          <p className="mt-1">What you typed here is saved, but the new handout doesn’t show it.</p>
          <button type="button" className={`${smallSecondaryButtonClass} mt-2`} onClick={() => router.refresh()}>
            Open the new handout
          </button>
        </Message>
      )}
      {children}
    </div>
  );
}
