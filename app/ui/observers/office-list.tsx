"use client";

import QRCode from "qrcode";
import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { CopyButton } from "@/app/ui/copy-button";
import { LocalTime } from "@/app/ui/local-time";
import { useLetters } from "@/app/ui/observers/letters";
import { StudentFinder } from "@/app/ui/observers/student-finder";
import { useToast } from "@/app/ui/toast";
import {
  addInvitedStudent,
  cancelInvitation,
  confirmObserverEmail,
  makeSignInLink,
  remakeInvitation,
  setInvitedRelation,
  setInvitedStudent,
  setObserverRelation,
  setObserverStudent,
} from "@/lib/observers-actions";
import {
  filterObservers,
  inviteMessage,
  joinPath,
  RELATIONS,
  signInLinkPath,
  spacedCode,
  statusOf,
  STATUS_WORDS,
  type FollowedStudent,
  type MadeInvitation,
  type Relation,
  type ObserverFilter,
  type ObserverStatus,
  type OfficeObserver,
} from "@/lib/observers";
import type { SchoolOffice } from "@/lib/observers-data";

const FILTERS: [ObserverFilter, string][] = [
  ["all", "All"],
  ["joined", "Joined"],
  ["waiting", "Waiting"],
  ["fix", "Needs a fix"],
];
const CHIP: Record<ObserverStatus, string> = {
  joined: "bg-white text-slate-900 ring-slate-400",
  waiting: "bg-late text-lateink ring-lateink",
  expired: "bg-white text-red-800 ring-red-800",
  check: "bg-white text-red-800 ring-red-800",
};
/** Rows shown before "Show more". */
const MOST = 100;
const OFFLINE = { error: "That didn’t go through. Check your connection, then try again." };

/** The office's page: everyone who follows a student, or was asked to (docs/observers-design.md). */
export function OfficeList({ observers, office, now }: { observers: OfficeObserver[]; office: SchoolOffice; now: number }) {
  const [filter, setFilter] = useState<ObserverFilter>("all");
  const [q, setQ] = useState("");
  const [most, setMost] = useState(MOST);
  const [open, setOpen] = useState<string | null>(null);
  const { print, busy, letters } = useLetters(office);
  const shown = filterObservers(observers, filter, q, now);
  const fixes = filterObservers(observers, "fix", "", now).length;

  return (
    <>
      <div className="print:hidden">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Show" className="segments">
            {FILTERS.map(([f, label]) => (
              <button key={f} type="button" className="segment" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {label}
                {f === "fix" && fixes > 0 && ` (${fixes})`}
              </button>
            ))}
          </div>
          <input type="search" aria-label="Search observers or students" placeholder="Search observers or students" className="box-input w-full px-3 sm:w-80" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <section className="panel overflow-hidden" aria-label="Observers">
          {shown.length > 0 ? (
            <ul className="divide-y divide-slate-200 text-sm" data-testid="office-observers">
              {shown.slice(0, most).map((o) => (
                <Row key={`${o.kind}:${o.id}`} o={o} status={statusOf(o, now)} open={open === o.id} toggle={() => setOpen(open === o.id ? null : o.id)} print={print} printing={busy} />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm text-slate-600" role="status">
              {observers.length === 0 ? "No observers yet. Invite the first one, or add many from a list." : q.trim() ? "Nobody matches. Try another name." : filter === "fix" ? "Nothing to fix." : "Nobody here right now."}
            </p>
          )}
          {shown.length > most && (
            <p className="border-t border-itemline px-4 py-2.5 text-sm">
              <button type="button" className="min-h-9 font-semibold text-brand-700 underline underline-offset-2" onClick={() => setMost(most + MOST)}>
                Show more ({(shown.length - most).toLocaleString("en-US")})
              </button>
            </p>
          )}
        </section>
      </div>
      {letters}
    </>
  );
}

function When({ o, status }: { o: OfficeObserver; status: ObserverStatus }) {
  if (status === "check") return <>Joined with a different email</>;
  if (status === "joined")
    return (
      <>
        Since <LocalTime value={o.at} monthDay />
      </>
    );
  if (status === "expired")
    return (
      <>
        Invitation expired <LocalTime value={o.expiresAt!} monthDay />
      </>
    );
  return (
    <>
      Invited <LocalTime value={o.at} monthDay />, works until <LocalTime value={o.expiresAt!} monthDay />
    </>
  );
}

function Row({ o, status, open, toggle, print, printing }: { o: OfficeObserver; status: ObserverStatus; open: boolean; toggle: () => void; print: (list: MadeInvitation[]) => void; printing: boolean }) {
  const id = useId();
  return (
    <li data-testid="office-observer">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <div className="min-w-0 grow basis-56">
          <p className="font-semibold text-slate-900 wrap-anywhere">{o.name}</p>
          <p className="text-slate-600 wrap-anywhere">{o.email ?? "No email"}</p>
        </div>
        <p className="min-w-0 grow basis-48 text-slate-900 wrap-anywhere">{o.students.map((s) => s.name).join(", ") || "No students"}</p>
        <div className="min-w-0 grow basis-64">
          <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${CHIP[status]}`}>{STATUS_WORDS[status]}</span>
          <p className="mt-0.5 text-slate-600">
            <When o={o} status={status} />
          </p>
        </div>
        <button type="button" className="btn btn-small btn-plain" aria-expanded={open} aria-controls={id} aria-label={`${open ? "Close" : "Open"} ${o.name}`} onClick={toggle}>
          {open ? "Close" : "Open"}
        </button>
      </div>
      <div id={id} hidden={!open} className="border-t border-itemline bg-slate-50 px-4 py-3">
        {open && (
          <div className="grid gap-5 md:grid-cols-2">
            <Follows o={o} />
            <GettingIn o={o} status={status} print={print} printing={printing} />
          </div>
        )}
      </div>
    </li>
  );
}

function Follows({ o }: { o: OfficeObserver }) {
  const id = useId();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (s: FollowedStudent, on: boolean) => (s.studentId && !s.lineId ? setObserverStudent(o.id, s.studentId, on) : setInvitedStudent(s.lineId!, on)).catch(() => OFFLINE);

  const relate = (s: FollowedStudent, r: Relation) => (s.studentId && !s.lineId ? setObserverRelation(o.id, s.studentId, r) : setInvitedRelation(s.lineId!, r)).catch(() => OFFLINE);
  // Back as they were, also who they are to the student.
  const putBack = async (s: FollowedStudent) => {
    const r = await set(s, true);
    return !r.error && s.relation && !s.lineId ? relate(s, s.relation) : r;
  };
  const choose = (s: FollowedStudent, r: Relation) =>
    start(async () => {
      setError(null);
      const done = await relate(s, r);
      if (done.error) setError(done.error);
      else toast({ message: `Saved. ${o.name} is ${s.name}’s ${r === "guardian" ? "parent or guardian" : "tutor, or someone else"}.` });
    });

  const remove = (s: FollowedStudent) =>
    start(async () => {
      setError(null);
      const r = await set(s, false);
      if (r.error) setError(r.error);
      else toast({ message: o.kind === "joined" ? `${o.name} can’t see ${s.name} anymore.` : `${s.name} is off ${o.name}’s invitation.`, undo: () => putBack(s) });
    });
  const add = (s: { id: string; name: string }) =>
    start(async () => {
      setError(null);
      const r = await (o.kind === "joined" ? setObserverStudent(o.id, s.id, true) : addInvitedStudent(o.id, s.id)).catch(() => OFFLINE);
      if (r.error) return setError(r.error);
      setAdding(false);
      toast({ message: o.kind === "joined" ? `${o.name} can see ${s.name} now.` : `${s.name} is on ${o.name}’s invitation.` });
    });

  return (
    <div>
      <h3 className="font-semibold">Follows</h3>
      {o.students.length > 0 ? (
        <ul className="mt-1.5 space-y-1.5">
          {o.students.map((s) => (
            <li key={s.studentId ?? s.lineId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-itemline bg-white px-3 py-1.5">
              <span className="min-w-0 flex-1 basis-32 wrap-anywhere">{s.name}</span>
              <select className="box-input max-w-full px-2" aria-label={`Who ${o.name} is to ${s.name}`} value={s.relation ?? ""} disabled={pending} onChange={(e) => choose(s, e.target.value as Relation)}>
                {!s.relation && (
                  <option value="" disabled>
                    Who are they?
                  </option>
                )}
                {RELATIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.name}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-small btn-plain" aria-label={`Remove ${s.name} from ${o.name}`} disabled={pending} onClick={() => remove(s)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-slate-600">No students. They can still sign in, and see nothing.</p>
      )}
      {o.students.length > 0 && (
        <p className="mt-1.5 text-slate-600">
          Only a parent or guardian sees conduct, and the reasons for absences.{o.students.some((s) => !s.relation) && " Until you choose, they don’t."}
        </p>
      )}
      <div className="mt-2">
        {adding ? (
          <StudentFinder id={`${id}-add`} label="Find a student to add" autoFocus without={o.students.flatMap((s) => (s.studentId ? [s.studentId] : []))} onPick={add} />
        ) : (
          <button type="button" className="btn btn-small btn-plain" onClick={() => setAdding(true)}>
            Add a student
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 font-semibold text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}

type Ready = { invitation: MadeInvitation; link?: undefined } | { invitation?: undefined; link: string; square: string };

function GettingIn({ o, status, print, printing }: { o: OfficeObserver; status: ObserverStatus; print: (list: MadeInvitation[]) => void; printing: boolean }) {
  const toast = useToast();
  const [ready, setReady] = useState<Ready | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<{ error?: string } | void>) =>
    start(async () => {
      setError(null);
      const r = await work().catch(() => OFFLINE);
      if (r?.error) setError(r.error);
    });

  const newInvitation = () =>
    run(async () => {
      const r = await remakeInvitation(o.id);
      if (r.made) setReady({ invitation: r.made });
      return r;
    });
  const signInLink = () =>
    run(async () => {
      const r = await makeSignInLink(o.id);
      if (r.token === undefined) return r;
      const link = window.location.origin + signInLinkPath(r.token);
      setReady({ link, square: await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) });
    });

  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Getting in</h3>
      {status === "check" && (
        <>
          <p className="text-slate-900">
            Someone used this invitation with a different email, <span className="wrap-anywhere">{o.email}</span>. If that’s not who you invited, remove the student.
          </p>
          <button
            type="button"
            className="btn btn-small btn-plain"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const r = await confirmObserverEmail(o.id);
                if (!r.error) toast({ message: `${o.name}’s email is marked as right.` });
                return r;
              })
            }
          >
            It’s the right person
          </button>
        </>
      )}
      {ready?.invitation ? (
        <>
          <p className="text-slate-900">
            Ready. Copy it into an email, or print it. The code is <strong className="font-mono whitespace-nowrap">{spacedCode(ready.invitation.code)}</strong>.
          </p>
          <p className="flex flex-wrap gap-2">
            <CopyButton label="Copy message" text={() => inviteMessage(ready.invitation, window.location.origin)} className="btn btn-small btn-main" />
            <CopyButton label="Copy link" text={() => window.location.origin + joinPath(ready.invitation.code)} />
            <button type="button" className="btn btn-small btn-plain" disabled={printing} aria-busy={printing} onClick={() => print([ready.invitation])}>
              Print letter
            </button>
          </p>
        </>
      ) : ready ? (
        <>
          <p className="text-slate-900">Ready. Copy it into an email, or have them scan the square with their phone. Give it only to {o.name}: it signs in as them.</p>
          <span className="block w-32 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label="A square to scan with a phone" dangerouslySetInnerHTML={{ __html: ready.square }} />
          <CopyButton label="Copy link" text={ready.link} className="btn btn-small btn-main" testId="copy-sign-in-link" />
        </>
      ) : o.kind === "invited" ? (
        <>
          <p className="text-slate-600">{status === "expired" ? "The old invitation has expired." : "Lost the first one? The old one stops working."}</p>
          <p className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-small btn-plain" disabled={pending || o.students.length === 0} aria-busy={pending} onClick={newInvitation}>
              Make a new invitation
            </button>
            <button
              type="button"
              className="btn btn-small btn-plain"
              disabled={pending}
              onClick={async () => {
                if (!(await askConfirm({ message: `Take ${o.name} off the list? Their invitation stops working.`, action: "Take off the list" }))) return;
                run(async () => {
                  const r = await cancelInvitation(o.id);
                  if (!r.error) toast({ message: `${o.name} is off the list.` });
                  return r;
                });
              }}
            >
              Take off the list
            </button>
          </p>
        </>
      ) : o.canLink ? (
        <>
          <p className="text-slate-600">If they can’t get in. It works once, for 24 hours.</p>
          <button type="button" className="btn btn-small btn-plain" disabled={pending} aria-busy={pending} onClick={signInLink}>
            Make a sign-in link
          </button>
        </>
      ) : (
        <p className="text-slate-600">They also have a school account here, so they sign in with that.</p>
      )}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}
