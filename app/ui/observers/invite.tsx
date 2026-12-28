"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { CopyButton } from "@/app/ui/copy-button";
import { inputClass } from "@/app/ui/form-styles";
import { useLetters } from "@/app/ui/observers/letters";
import { StudentFinder } from "@/app/ui/observers/student-finder";
import { firstNameOf } from "@/lib/class-overview";
import { makeInvitations } from "@/lib/observers-actions";
import { andNames, inviteMessage, joinPath, RELATIONS, spacedCode, untilText, type AddedToAccount, type MadeInvitation, type OfficeStudent, type Relation } from "@/lib/observers";
import type { SchoolOffice } from "@/lib/observers-data";

/** The office invites one person, for one student or several (docs/observers-design.md). */
export function InviteObserver({ office, start }: { office: SchoolOffice; /** A student already picked: opened from their page. */ start: OfficeStudent[] }) {
  const id = useId();
  const [picked, setPicked] = useState(start);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [relation, setRelation] = useState<Relation | null>(null);
  const [made, setMade] = useState<{ invitation: MadeInvitation; added?: undefined } | { invitation?: undefined; added: AddedToAccount } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, go] = useTransition();
  const top = useRef<HTMLHeadingElement>(null);
  const { print, busy, letters } = useLetters(office);

  const them = picked.length > 0 ? andNames(picked.map((p) => firstNameOf(p.name))) : "the student";

  const make = () =>
    go(async () => {
      setError(null);
      if (picked.length === 0) return setError("Choose at least one student.");
      if (!name.trim()) return setError("Enter the observer’s name.");
      if (!relation) return setError(`Choose who they are to ${them}.`);
      const r = await makeInvitations([{ name, email, students: picked.map((p) => p.id), waiting: [], relation }]).catch(() => ({ error: "That didn’t go through. Check your connection, then try again.", made: undefined, added: undefined }));
      if (r.error !== undefined) return setError(r.error);
      setMade(r.made[0] ? { invitation: r.made[0] } : { added: r.added[0] });
      requestAnimationFrame(() => top.current?.focus());
    });
  const again = () => {
    setPicked([]);
    setName("");
    setEmail("");
    setRelation(null);
    setMade(null);
  };

  if (made) {
    return (
      <>
        <div className="space-y-4 print:hidden" data-testid="invitation-ready">
          <section className="panel overflow-hidden">
            <header className="bar px-4 py-2">
              <h2 ref={top} tabIndex={-1} className="text-lg font-bold outline-none">
                {made.invitation ? `Ready for ${made.invitation.name}` : `${made.added.name} is all set`}
              </h2>
            </header>
            {made.invitation ? (
              <Ready i={made.invitation} print={() => print([made.invitation])} busy={busy} />
            ) : (
              <p className="px-4 py-4 text-sm">
                They already have an account, so <strong>{andNames([...made.added.students, ...made.added.waiting])}</strong> {made.added.students.length + made.added.waiting.length === 1 ? "was" : "were"} added to it. There’s nothing to send.
              </p>
            )}
          </section>
          <p className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-plain" onClick={again}>
              Invite another
            </button>
            <Link href="/observers" className="btn btn-plain">
              Back to observers
            </Link>
          </p>
        </div>
        {letters}
      </>
    );
  }

  return (
    <section className="panel overflow-hidden">
      <form
        className="space-y-5 px-4 py-4"
        noValidate
        onChange={() => setError(null)}
        onSubmit={(e) => {
          e.preventDefault();
          make();
        }}
        data-testid="invite-observer"
      >
        <div>
          <label htmlFor={`${id}-find`} className="block text-sm font-semibold text-slate-900">
            Which students?
          </label>
          <p className="mt-0.5 text-sm text-slate-600">One invitation covers all of them.</p>
          {picked.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2" aria-label="Picked">
              {picked.map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-lg border border-box bg-white py-1 pr-1 pl-3 text-sm font-semibold">
                  {p.name}
                  <button type="button" className="flex size-8 items-center justify-center rounded-md hover:bg-slate-100 max-sm:size-11" aria-label={`Take ${p.name} off`} onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}>
                    <svg viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2">
            <StudentFinder
              id={`${id}-find`}
              without={picked.map((p) => p.id)}
              onPick={(s) => {
                setPicked((now) => [...now, s]);
                setError(null);
              }}
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-slate-900">
              Observer’s name
            </label>
            <input id={`${id}-name`} className={inputClass} value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`${id}-email`} className="block text-sm font-semibold text-slate-900">
              Email <span className="font-normal text-slate-600">(if they have one)</span>
            </label>
            <input id={`${id}-email`} type="email" className={inputClass} value={email} maxLength={320} autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        <fieldset className="text-sm">
          <legend className="mb-1 font-semibold text-slate-900">Who are they to {them}?</legend>
          <div className="divide-y divide-slate-200 rounded-lg border border-itemline">
            {RELATIONS.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-start gap-3 px-4 py-3">
                <input type="radio" name={`${id}-relation`} className="mt-0.5 size-5 shrink-0 accent-navy" checked={relation === o.value} onChange={() => setRelation(o.value)} />
                <span>
                  <span className="block font-semibold text-slate-900">{o.name}</span>
                  <span className="block text-slate-600">{o.sees}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm text-slate-600">If they already follow a student here, the new ones are added to their account and they don’t need an invitation.</p>
        {error && (
          <p role="alert" className="text-sm font-semibold text-red-800">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-main" disabled={pending} aria-busy={pending}>
          {pending ? "Making it…" : "Make the invitation"}
        </button>
      </form>
    </section>
  );
}

function Ready({ i, print, busy }: { i: MadeInvitation; print: () => void; busy: boolean }) {
  const origin = window.location.origin;
  const message = inviteMessage(i, origin);
  return (
    <div className="grid gap-5 px-4 py-4 text-sm sm:grid-cols-2">
      <div className="space-y-3">
        <p>
          Follows <strong>{andNames([...i.students, ...i.waiting])}</strong>. Works once, until <strong>{untilText(i.expiresAt)}</strong>.
        </p>
        <h3 className="font-semibold">Send it yourself</h3>
        <p className="rounded-lg border border-itemline bg-slate-50 px-3 py-2 wrap-anywhere" data-testid="invite-message">
          {message}
        </p>
        <p className="flex flex-wrap gap-2">
          <CopyButton label="Copy message" text={message} className="btn btn-main" />
          <CopyButton label="Copy link" text={origin + joinPath(i.code)} className="btn btn-plain" />
        </p>
      </div>
      <div className="space-y-3">
        <h3 className="font-semibold">Or on paper</h3>
        <p>
          A one-page letter with a square to scan and the code{" "}
          <strong className="font-mono whitespace-nowrap" data-testid="invite-code">
            {spacedCode(i.code)}
          </strong>
          .
        </p>
        <button type="button" className="btn btn-plain" onClick={print} disabled={busy} aria-busy={busy}>
          Print the letter
        </button>
        <p className="text-slate-600">Lost it later? Make a new one from the list. The old one stops working.</p>
      </div>
    </div>
  );
}
