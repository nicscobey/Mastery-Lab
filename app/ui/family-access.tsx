"use client";

import { useState, useTransition } from "react";
import { LocalTime } from "@/app/ui/local-time";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { makeFamilyCode } from "@/lib/family-actions";
import type { MyFamily } from "@/lib/family-view";

// Profile › Observers (docs/roles-design.md §3): a student makes a one-use
// code for a parent, guardian or tutor, and sees who is linked. Only the student can
// see the code, once; the database keeps its hash.
export function FamilyAccess({ family }: { family: MyFamily }) {
  const [made, setMade] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const waiting = made ? made.expiresAt : family.codeExpiresAt;

  const make = () =>
    start(async () => {
      setError(null);
      const r = await makeFamilyCode();
      if (r.error || !r.code || !r.expiresAt) setError(r.error ?? "That didn't go through. Check your connection, then try again.");
      else setMade({ code: r.code, expiresAt: r.expiresAt });
    });

  return (
    <div className="space-y-4 px-5 py-4 text-sm" data-testid="family-access">
      {family.parents.length > 0 ? (
        <div>
          <p className="font-medium text-slate-900">They can see your classes</p>
          <ul className="mt-1 space-y-1" data-testid="family-parents">
            {family.parents.map((p, i) => (
              <li key={i} className="text-slate-700">
                {p.name} <span className="text-slate-500">· since <LocalTime value={p.linkedAt} monthDay /></span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-slate-500">They see what you see: your classes, what&apos;s due, your grades and your skill levels. They can&apos;t change anything. To remove someone, ask your teacher.</p>
        </div>
      ) : (
        <p className="text-slate-600">
          No one yet. An observer you add sees what you see: your classes, what&apos;s due, your grades and your skill levels. They can&apos;t change anything.
        </p>
      )}

      {made ? (
        <div className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3" role="status">
          <p className="text-slate-700">Your observer code:</p>
          <p className="mt-1 font-mono text-2xl font-semibold tracking-[0.3em] text-slate-900" data-testid="family-code">
            {made.code}
          </p>
          <p className="mt-1 text-slate-600">
            Works once, until <LocalTime value={made.expiresAt} monthDay />. Your observer signs up for STEMwise, then enters it
            on their Home page. This is the only time you&apos;ll see it.
          </p>
        </div>
      ) : (
        waiting && (
          <p className="text-slate-600" data-testid="family-code-waiting">
            A code you made works until <LocalTime value={waiting} monthDay />. Lost it? Make a new one (the old one stops working).
          </p>
        )
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
          {error}
        </p>
      )}
      <button type="button" onClick={make} disabled={pending} aria-busy={pending} className={secondaryButtonClass} data-testid="make-family-code">
        {pending ? "Making a code…" : made || waiting ? "Make a new code" : "Make an observer code"}
      </button>
    </div>
  );
}
