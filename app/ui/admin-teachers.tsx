"use client";

import { askConfirm } from "@/app/ui/confirm";
import { useActionState, useId, useState, useTransition } from "react";
import { LocalTime } from "@/app/ui/local-time";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { cancelInvite, inviteTeacher, removeFamilyLink, type InviteResult } from "@/lib/admin-actions";
import type { AdminFamilyLink, AdminInvite } from "@/lib/admin";

// Admin › Invite a teacher: the code shows once (only its hash is kept).
export function InviteTeacherForm() {
  const id = useId();
  const [state, action, pending] = useActionState<InviteResult, FormData>(inviteTeacher, {});
  return (
    <form action={action} className="space-y-3" data-testid="invite-teacher-form">
      <div>
        <label htmlFor={`${id}-email`} className="block text-sm font-medium text-slate-700">
          Teacher&apos;s email
        </label>
        <input id={`${id}-email`} name="email" type="email" autoComplete="off" required placeholder="name@school.org" className={inputClass} />
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state.code && (
        <div role="status" className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-slate-700">
          <p>
            Invitation for <span className="font-medium text-slate-900">{state.email}</span>. Send them this code:
          </p>
          <p className="mt-1 font-mono text-base font-semibold break-all text-slate-900" data-testid="invite-code">
            {state.code}
          </p>
          <p className="mt-1">
            They create an account with that email, then open Home › &quot;Redeem a teacher invitation&quot;. It works for 14 days. This is the
            only time you&apos;ll see it.
          </p>
        </div>
      )}
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Inviting…" : "Invite teacher"}
      </button>
    </form>
  );
}

export function WaitingInvites({ invites }: { invites: AdminInvite[] }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  if (invites.length === 0) return <p className="px-5 py-4 text-sm text-slate-600">No invitations waiting.</p>;
  return (
    <div>
      <ul className="divide-y divide-slate-100" data-testid="waiting-invites">
        {invites.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
            <span className="min-w-0 wrap-anywhere">
              <span className="font-medium text-slate-900">{i.email}</span>
              <span className="text-slate-500">
                {" "}
                · works until <LocalTime value={i.expiresAt} monthDay />
              </span>
            </span>
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={busy === i.id}
              onClick={() =>
                start(async () => {
                  setBusy(i.id);
                  setError(null);
                  const r = await cancelInvite(i.id);
                  if (r.error) setError(r.error);
                  setBusy(null);
                })
              }
            >
              {busy === i.id ? "Canceling…" : "Cancel invitation"}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mx-5 mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

// Admin › Family links: who is linked to whom, and Remove (asks first).
export function FamilyLinks({ links }: { links: AdminFamilyLink[] }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  if (links.length === 0) return <p className="px-5 py-4 text-sm text-slate-600">No parents linked yet.</p>;
  return (
    <div>
      <ul className="divide-y divide-slate-100" data-testid="family-links">
        {links.map((l) => {
          const key = `${l.parentId}:${l.studentId}`;
          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-slate-900">{l.parentName}</span>
                <span className="text-slate-500"> sees </span>
                <span className="font-medium text-slate-900">{l.studentName}</span>
                <span className="text-slate-500">
                  {" "}
                  · since <LocalTime value={l.since} monthDay />
                </span>
              </span>
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={busy === key}
                onClick={async () => {
                  if (!(await askConfirm({ message: `Remove ${l.parentName}'s access to ${l.studentName}? ${l.studentName} can make a new family code to link them again.`, action: "Remove access" }))) return;
                  start(async () => {
                    setBusy(key);
                    setError(null);
                    const r = await removeFamilyLink(l.parentId, l.studentId);
                    if (r.error) setError(r.error);
                    setBusy(null);
                  });
                }}
              >
                {busy === key ? "Removing…" : "Remove"}
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mx-5 mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
