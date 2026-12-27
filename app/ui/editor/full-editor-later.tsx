"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { FullEditor as Editor } from "@/app/ui/editor/full-editor";

// The full editor, sent to the browser only when a page shows one. It and the
// math it draws are about 250 KB, a third of a page like Grades or Units that
// has an editor behind a button, or only borrows a switch from a page that has
// one. Where the editor is on the page from the start, use full-editor.tsx.

type Props = ComponentProps<typeof Editor>;

/** In the editor's place when it can't be fetched. An error here would take the whole page, with words not saved yet. */
function DidNotLoad({}: Props) {
  return (
    <p role="alert" className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">
      The editor didn&apos;t load. Check your connection, save your other changes, and reload the page.
    </p>
  );
}

/** Tries again for about 10 seconds, so a short drop in the connection isn't seen. */
async function load(): Promise<React.ComponentType<Props>> {
  for (let tries = 0; tries < 5; tries++) {
    if (tries > 0) await new Promise((wake) => setTimeout(wake, 2500));
    try {
      return (await import("@/app/ui/editor/full-editor")).FullEditor;
    } catch {
      // Tried again below, or the note above.
    }
  }
  return DidNotLoad;
}

export const FullEditor = dynamic(load, {
  loading: () => <p className="min-h-32 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600">Loading…</p>,
});
