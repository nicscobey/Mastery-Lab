"use client";

import { primaryButtonClass } from "@/app/ui/form-styles";
import { LabDialog } from "./lab-dialog";
import type { SyncStatus } from "./attempt-sync";

/** Why the lab isn't saving: a teacher's Preview (or the test tools), or no server. */
export type SaveNoteKind = "preview" | "unsaved" | null;

/** What saving is doing, beside the Menu while it's working: "All changes saved" when all is well. */
const SAVED: Partial<Record<SyncStatus, string>> = { saved: "All changes saved", saving: "Saving…", retrying: "Not saved yet: trying again…" };

/**
 * Beside the Menu: whether the student's work is saved. When saving works,
 * a quiet "All changes saved" (or "Saving…"); when it doesn't, a note
 * saying why.
 */
export function SaveNote({ note, status }: { note: SaveNoteKind; status: SyncStatus }) {
  if (!note && status !== "elsewhere" && status !== "ended") {
    const text = SAVED[status];
    return text ? (
      <p
        className={`self-center rounded-full px-3 py-1 text-xs font-medium shadow ring-1 ${status === "retrying" ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-white/90 text-slate-600 ring-slate-200"}`}
        role="status"
        data-testid="save-status"
      >
        {status === "saved" && (
          <span aria-hidden className="mr-1 text-emerald-600">
            ✓
          </span>
        )}
        {status === "saved" ? (
          <>
            {/* Short on a phone, where the top bar is narrow. */}
            <span className="sm:hidden">Saved</span>
            <span className="max-sm:hidden">{text}</span>
          </>
        ) : (
          text
        )}
      </p>
    ) : null;
  }
  return (
    <div className="flex max-w-md items-center self-center gap-3 rounded-full bg-amber-50 px-4 py-1.5 text-sm text-amber-900 shadow ring-1 ring-amber-200" role="status" data-testid="save-note">
      {status === "elsewhere" ? (
        <>
          This lab is open in another tab or window, so this one has stopped saving.
          <button type="button" onClick={() => window.location.reload()} className="font-semibold underline">
            Continue here
          </button>
        </>
      ) : status === "ended" ? (
        "This attempt has already been handed in, so changes here aren't saved."
      ) : note === "preview" ? (
        // One word on a phone, so it stays clear of the Notebook button.
        <span className="whitespace-nowrap">
          Preview<span className="max-sm:sr-only">: nothing is saved.</span>
        </span>
      ) : (
        "Can't reach the server: your progress isn't being saved."
      )}
    </div>
  );
}

/** Leave lab's confirmation, saying what happens to the student's work. */
export function LeaveDialog({ note, status, ended, onStay, onLeave }: { note: SaveNoteKind; status: SyncStatus; ended: boolean; onStay: () => void; onLeave: () => void }) {
  return (
    <LabDialog title="Leave the lab?" onClose={onStay} testId="leave-confirm" closeLabel="Stay">
      <p className="text-sm text-slate-700">
        {note === "preview"
          ? "This is a preview, so nothing is saved."
          : note === "unsaved" || status === "elsewhere"
            ? "Your progress isn't being saved right now."
            : ended
              ? "You've finished this lab."
              : "Your progress is saved. You'll come back to where you left off."}
      </p>
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="leave-yes">
          Leave lab
        </button>
      </div>
    </LabDialog>
  );
}
