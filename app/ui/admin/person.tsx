"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { askConfirm } from "@/app/ui/confirm";
import { dangerButtonClass, inputClass, primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { changeEmail, renamePerson, setAdmin, setSignIn, signOutEverywhere } from "@/lib/admin-actions";
import { calledName, plural, turnOffSays, type Person } from "@/lib/admin-people";
import { setObserverStudent } from "@/lib/observers-actions";
import { adminClassesOf, adminPersonPath, inviteObserverPath } from "@/lib/paths";

type Result = { error?: string };

/** Runs one change: what's running, and what went wrong. */
function useChange() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (change: () => Promise<Result>, done?: () => void) =>
    start(async () => {
      setError(null);
      const r = await change();
      if (r.error) setError(r.error);
      else done?.();
    });
  return { error, pending, run, clear: () => setError(null) };
}

/** "Signing in": why this person can't get in, with the one thing that fixes it. Rare changes are in the "…" menu. */
export function SigningIn({ person }: { person: Person }) {
  const called = calledName(person.name);
  const [open, setOpen] = useState<"off" | "name" | "email" | null>(null);
  const { error, pending, run } = useChange();
  const toast = useToast();
  const signOut = async () => {
    const yes = await askConfirm({
      message: `Sign ${called} out everywhere? ${called} is signed out on every computer and phone, and can sign back in with the same password.`,
      action: "Sign out everywhere",
    });
    if (yes) run(() => signOutEverywhere(person.id), () => toast({ message: `${called} is signed out everywhere.` }));
  };
  return (
    <section className="panel" data-testid="signing-in">
      <header className="bar flex items-center justify-between gap-4 rounded-t-[inherit] px-4 py-2">
        <h2 className="text-lg font-bold">Signing in</h2>
        {!person.elsewhere && <PersonMenu
          person={person}
          onName={() => setOpen("name")}
          onEmail={() => setOpen("email")}
          onSignOut={signOut}
          onOff={() => setOpen("off")}
        />}
      </header>
      <div className="space-y-3 p-4 text-sm">
        <Status person={person} called={called} pending={pending} onTurnOn={() => run(() => setSignIn(person.id, true), () => toast({ message: `${called} can sign in again.` }))} />
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>
      {person.elsewhere && (
        <p className="border-t border-itemline px-4 py-2.5 text-sm text-slate-600" data-testid="also-elsewhere">
          {called} is also at another school, so one school can&rsquo;t change this name, email or sign-in. To change them, send STEMwise staff a message with Help.
        </p>
      )}
      <dl className="divide-y divide-slate-200 border-t border-itemline text-sm">
        <Fact name="Signs in with">{person.email ?? "No email"}</Fact>
        <Fact name="Last here">{person.lastHere ? <LocalTime value={person.lastHere} /> : "Not yet"}</Fact>
      </dl>
      {open === "off" && <TurnOff person={person} called={called} onClose={() => setOpen(null)} />}
      {open === "name" && (
        <ChangeOne
          title="Change name" label="Name" type="text" was={person.name} onClose={() => setOpen(null)}
          note={`Everyone sees the new name, also on work ${called} has already done.`}
          save={(v) => renamePerson(person.id, v)}
        />
      )}
      {open === "email" && (
        <ChangeOne
          title="Change email" label="Email" type="email" was={person.email ?? ""} onClose={() => setOpen(null)}
          note={`${called} signs in with the new email from now on. The password stays the same.`}
          save={(v) => changeEmail(person.id, v)}
        />
      )}
    </section>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
      <dt className="w-28 shrink-0 font-semibold text-slate-900">{name}</dt>
      <dd className="min-w-0 flex-1 basis-44 wrap-anywhere">{children}</dd>
    </div>
  );
}

function Status({ person, called, pending, onTurnOn }: { person: Person; called: string; pending: boolean; onTurnOn: () => void }) {
  const ready = useInBrowser();
  if (person.off) {
    return (
      <Message kind="warn" title={`${called}’s sign-in is off.`} testId="sign-in-status">
        <p>
          {person.off.by ?? "An admin"} turned it off on <LocalTime value={person.off.at} dateOnly />.
        </p>
        <button type="button" className={`${smallPrimaryButtonClass} mt-2`} disabled={!ready || pending} aria-busy={pending} onClick={onTurnOn}>
          {pending ? "Turning on…" : "Turn it back on"}
        </button>
      </Message>
    );
  }
  if (!person.confirmed) {
    return (
      <Message kind="warn" title={`${called} hasn’t confirmed this email yet.`} testId="sign-in-status">
        <p>STEMwise sent a link to it when {called} made the account. {called} has to open that link once. If the email has a typo, change it in the menu above.</p>
      </Message>
    );
  }
  if (person.kind === "student" && person.inClasses.length === 0) {
    return (
      <Message kind="warn" title={`${called} can sign in, but isn’t in a class.`} testId="sign-in-status">
        <p>{called} needs a class code from a teacher. If {called} was in a class before, look for a second account with the same name.</p>
        <Link href={`/admin?q=${encodeURIComponent(person.name)}`} className={`${smallSecondaryButtonClass} mt-2`}>
          Look for {called} in People
        </Link>
      </Message>
    );
  }
  return (
    <Message kind="good" title={`${called} can sign in.`} testId="sign-in-status">
      <p>{called} signs in with this email and a password.</p>
    </Message>
  );
}

function PersonMenu({ person, onName, onEmail, onSignOut, onOff }: { person: Person; onName: () => void; onEmail: () => void; onSignOut: () => void; onOff: () => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const ready = useInBrowser();
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        el.querySelector("summary")?.focus();
      } else if (el.contains(e.target as Node)) return;
      el.open = false;
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const item = (label: string, onClick: () => void, remove = false) => (
    <button
      type="button"
      className={`menu-item ${remove ? "menu-remove" : ""}`}
      disabled={!ready}
      onClick={() => {
        if (ref.current) ref.current.open = false;
        onClick();
      }}
    >
      {label}
    </button>
  );
  return (
    <details ref={ref} className="relative">
      <summary aria-label={`More for ${person.name}`} className="icon-button cursor-pointer list-none text-lg font-bold [&::-webkit-details-marker]:hidden">
        ⋯
      </summary>
      <div className="menu menu-sheet paper absolute right-0 z-40 mt-2 w-60">
        {item("Change name", onName)}
        {item("Change email", onEmail)}
        {!person.me && !person.off && (
          <>
            {item("Sign out everywhere", onSignOut)}
            <div className="my-1 border-t border-itemline" />
            {item("Turn off sign-in", onOff, true)}
          </>
        )}
      </div>
    </details>
  );
}

function TurnOff({ person, called, onClose }: { person: Person; called: string; onClose: () => void }) {
  const { error, pending, run } = useChange();
  const toast = useToast();
  const students = person.teaches.reduce((n, c) => n + c.students, 0);
  const teaches = person.teaches.length > 0;
  return (
    <PopUp
      title={`Turn off sign-in for ${teaches ? called : person.name}?`}
      onClose={onClose}
      testId="turn-off"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={dangerButtonClass}
            disabled={pending}
            aria-busy={pending}
            onClick={() => run(() => setSignIn(person.id, false), () => {
              toast({ message: `${called}’s sign-in is off.`, undo: () => setSignIn(person.id, true) });
              onClose();
            })}
          >
            {pending ? "Turning off…" : teaches ? "Turn off anyway" : "Turn off sign-in"}
          </button>
          {teaches && (
            <Link href={adminClassesOf(person.id)} className={primaryButtonClass}>
              Move the classes first
            </Link>
          )}
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {teaches && (
          <Message kind="warn" title={`${called} still has ${plural(person.teaches.length, "class", "classes")}, with ${plural(students, "student")}.`}>
            <p>Move them to another teacher first. Until then, {called} can&rsquo;t grade work or answer students.</p>
          </Message>
        )}
        <ul className="list-disc space-y-1.5 pl-5 text-slate-900">
          {turnOffSays(person, called).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>You can turn it back on at any time.</p>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}

function ChangeOne({ title, label, type, was, note, save, onClose }: {
  title: string;
  label: string;
  type: "text" | "email";
  was: string;
  note: string;
  save: (value: string) => Promise<Result>;
  onClose: () => void;
}) {
  const id = useId();
  const [value, setValue] = useState(was);
  const { error, pending, run } = useChange();
  return (
    <PopUp
      title={title}
      size="question"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={id} className={primaryButtonClass} disabled={pending || !value.trim() || value.trim() === was} aria-busy={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form
        id={id}
        noValidate
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!pending && value.trim() && value.trim() !== was) run(() => save(value), onClose);
        }}
      >
        <label className="block font-semibold">
          {label}
          <input type={type} autoComplete="off" maxLength={type === "text" ? 80 : 320} value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} font-normal`} />
        </label>
        <p className="text-slate-600">{note}</p>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </form>
    </PopUp>
  );
}

/** Who follows a student, and Remove (asks first). */
export function StudentObservers({ person }: { person: Person }) {
  const called = calledName(person.name);
  const { error, pending, run } = useChange();
  const ready = useInBrowser();
  return (
    <Card title="Observers">
      {person.observers.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-600">No one follows {called}.</p>
      ) : (
        <ul className="divide-y divide-slate-200 text-sm" data-testid="person-observers">
          {person.observers.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span className="min-w-0 wrap-anywhere">
                <Link href={adminPersonPath(o.id)} className="block font-semibold text-brand-700 underline underline-offset-2">
                  {o.name}
                </Link>
                <span className="block text-slate-600">
                  Since <LocalTime value={o.since} dateOnly />
                </span>
              </span>
              <button
                type="button"
                className={smallSecondaryButtonClass}
                aria-label={`Remove ${o.name}`}
                disabled={!ready || pending}
                onClick={async () => {
                  if (await askConfirm({ message: `Remove ${o.name}'s access to ${person.name}? The office can add them again.`, action: "Remove access" })) {
                    run(() => setObserverStudent(o.id, person.id, false));
                  }
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mx-4 mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <p className="border-t border-itemline px-4 py-3">
        <Link href={inviteObserverPath(person.id)} className={smallSecondaryButtonClass}>
          Invite an observer
        </Link>
      </p>
    </Card>
  );
}

/** On a teacher's page: is this teacher an admin. Never your own. */
export function SchoolAdmin({ person }: { person: Person }) {
  const called = calledName(person.name);
  const { error, pending, run } = useChange();
  const ready = useInBrowser();
  return (
    <Card title="School admin">
      <div className="px-4 py-3 text-sm">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={person.isAdmin}
            disabled={!ready || pending || person.me}
            onChange={async () => {
              const on = !person.isAdmin;
              const yes = await askConfirm(
                on
                  ? { message: `Make ${called} an admin? ${called} can open these pages, turn sign-ins off and on, and make other teachers admins.`, action: "Make admin" }
                  : { message: `Stop ${called} from being an admin? ${called} keeps their classes and can't open these pages anymore.`, action: "Remove admin" },
              );
              if (yes) run(() => setAdmin(person.id, on));
            }}
          />
          <span>
            <span className="block font-medium text-slate-900">{person.me ? "You’re an admin" : `${called} is an admin`}</span>
            <span className="block text-slate-600">
              {person.me ? "Another admin has to change this for you." : "Admins can open these pages and help people sign in."}
            </span>
          </span>
        </label>
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}
