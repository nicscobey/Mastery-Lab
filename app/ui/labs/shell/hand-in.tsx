"use client";

import { primaryButtonClass } from "@/app/ui/form-styles";
import { LabDialog } from "./lab-dialog";

/** Hand in, bottom right: shown only once the work is complete. It asks first (HandInDialog). */
export function HandInButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${primaryButtonClass} shadow-lg`} data-testid="hand-in-open">
      Hand in
    </button>
  );
}

/** Hand in's question, the same in every lab: once handed in, the work can't change. `work`: what the lab has, if it takes no readings. */
export function HandInDialog({ work = "readings or answers", busy, error, onStay, onHandIn }: { work?: string; busy: boolean; error: string | null; onStay: () => void; onHandIn: () => void }) {
  return (
    <LabDialog title="Hand in your lab?" onClose={onStay} testId="hand-in-confirm" closeLabel="Keep working">
      <p className="text-sm text-slate-700">Once it&apos;s handed in, you can&apos;t change your {work}. Your report comes straight away.</p>
      {error && (
        <p className="mt-2 text-sm text-red-700" role="alert" data-testid="hand-in-error">
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={onHandIn} disabled={busy} className={primaryButtonClass} data-testid="hand-in-yes">
          {busy ? "Handing in…" : "Hand in"}
        </button>
      </div>
    </LabDialog>
  );
}
