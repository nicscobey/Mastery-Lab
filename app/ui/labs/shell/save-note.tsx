"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { SomeoneElse } from "@/app/ui/someone-else";
import type { Who } from "@/app/ui/use-who";
import { LabDialog } from "./lab-dialog";
import type { SyncStatus } from "./attempt-sync";

/** Why the lab isn't saving: a teacher's Preview (or the test tools), or no server. */
export type SaveNoteKind = "preview" | "unsaved" | null;

// Only when it's needed: it brings the sign-in code with it.
const SignInAgain = dynamic(() => import("@/app/ui/sign-in-again").then((m) => m.SignInAgain), { ssr: false });

/** What saving is doing, beside the Menu while it's working: "All changes saved" when all is well. */
const SAVED: Partial<Record<SyncStatus, string>> = { saved: "All changes saved", saving: "Saving…", retrying: "Not saved yet: trying again…" };

/**
 * Beside the Menu: whether the student's work is saved. When saving works,
 * a quiet "All changes saved" (or "Saving…"); when it doesn't, a note
 * saying why.
 */
export function SaveNote({ note, status, onSignIn, phone }: { note: SaveNoteKind; status: SyncStatus; onSignIn?: () => void; /** The lab works on a phone: there, bad news gets a line of its own under the buttons (the bar wraps). */ phone?: boolean }) {
  const ownLine = phone ? " max-sm:order-last max-sm:max-w-none max-sm:basis-full max-sm:rounded-lg" : "";
  if (!note && status !== "signed-out" && status !== "elsewhere" && status !== "ended") {
    const text = SAVED[status];
    return text ? (
      <p
        className={`self-center rounded-full px-3 py-1 text-xs font-medium shadow ring-1 ${status === "retrying" ? `bg-amber-50 text-amber-900 ring-amber-200${ownLine}` : "bg-white/90 text-slate-600 ring-slate-200"}`}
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
    <div className={`flex max-w-md items-center self-center gap-3 rounded-full bg-amber-50 px-4 py-1.5 text-sm text-amber-900 shadow ring-1 ring-amber-200${note === "preview" ? "" : ownLine}`} role="status" data-testid="save-note">
      {status === "elsewhere" ? (
        <>
          This lab is open in another tab or window, so this one has stopped saving.
          <button type="button" onClick={() => window.location.reload()} className="font-semibold underline">
            Continue here
          </button>
        </>
      ) : status === "signed-out" ? (
        <>
          You&apos;ve been signed out, so your latest work isn&apos;t saved.
          <button type="button" onClick={onSignIn} className="shrink-0 font-semibold underline">
            Sign in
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

/** Signed out in the middle of a lab: signing in again on the same page, so nothing on the bench is lost. Or the check of who is signed in refused the start. */
export function LabSignIn({ signIn }: { signIn: { asking: boolean; notMine: { again: () => void } | null; who: Who | null; close: () => void; done: () => void } }) {
  if (signIn.notMine) {
    const { again } = signIn.notMine;
    const here = new URL(window.location.href);
    const assignment = here.searchParams.get("assignment");
    return (
      // Over "Loading your lab", which has nothing to load.
      <div className="absolute inset-0 z-[60] flex items-center justify-center bg-slate-900/80 p-4" onKeyDown={(e) => e.stopPropagation()}>
        <div className="w-full max-w-lg">
          <SomeoneElse
            so="this lab didn’t start"
            then="press Try again"
            mine="lab"
            own={here.pathname.replace(/\/lab$/, "") + (assignment ? `?assignment=${assignment}` : "")}
            onTryAgain={again}
          />
        </div>
      </div>
    );
  }
  if (!signIn.asking) return null;
  return (
    // The lab's own keys (1 to 6, Enter for Salty) stay out of the box.
    <div onKeyDown={(e) => e.stopPropagation()}>
      <SignInAgain who={signIn.who} work="lab" clock={false} onSignedIn={signIn.done} onClose={signIn.close} />
    </div>
  );
}

/** What happens to their work if they leave now. */
function leaving(note: SaveNoteKind, status: SyncStatus, ended: boolean): string {
  if (note === "preview") return "This is a preview, so nothing is saved.";
  if (note === "unsaved" || status === "elsewhere") return "Your progress isn't being saved right now.";
  if (ended) return "You've finished this lab.";
  if (status === "signed-out") return "You've been signed out, so your latest work isn't saved. Stay and sign in to keep it.";
  if (status === "retrying") return "Your latest work isn't saved yet. Check your connection, and stay until it says “All changes saved”. If you leave now, you could lose it.";
  if (status === "saving") return "Saving your progress…";
  return "Your progress is saved. You'll come back to where you left off.";
}

/** Leave lab's confirmation, saying what happens to the student's work. `onOpen` saves what's waiting first. */
export function LeaveDialog({
  note,
  status,
  ended,
  onOpen,
  onStay,
  onLeave,
}: {
  note: SaveNoteKind;
  status: SyncStatus;
  ended: boolean;
  onOpen?: () => void;
  onStay: () => void;
  onLeave: () => void;
}) {
  const open = useRef(onOpen);
  useEffect(() => open.current?.(), []);
  const atRisk = !note && !ended && (status === "retrying" || status === "signed-out");
  return (
    <LabDialog title="Leave the lab?" onClose={onStay} testId="leave-confirm" closeLabel="Stay">
      <p className="text-sm text-slate-700" role="status">
        {leaving(note, status, ended)}
      </p>
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={onLeave} className={atRisk ? secondaryButtonClass : primaryButtonClass} data-testid="leave-yes">
          {atRisk ? "Leave anyway" : "Leave lab"}
        </button>
      </div>
    </LabDialog>
  );
}
