"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { inputClass } from "@/app/ui/form-styles";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { Field, Problem, ZoneField } from "@/app/ui/staff/fields";
import { useToast } from "@/app/ui/toast";
import { explain } from "@/lib/db-errors";
import { count } from "@/lib/schools";
import { domainsText, type StaffSchool } from "@/lib/staff";
import { agreementSaved, cancelAdminInvite, inviteAdmin, saveSchool, turnSchoolOff, turnSchoolOn } from "@/lib/staff-actions";
import { createClient } from "@/lib/supabase/client";

const LOST = "That didn’t save. Check your connection, then try again.";
type Result = { error?: string };

/** Runs one change, and says what went wrong. */
function useChange() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<Result>, then: () => void) =>
    start(async () => {
      setError(null);
      const r = await work().catch((): Result => ({ error: LOST }));
      if (r.error) setError(r.error);
      else then();
    });
  return { error, setError, pending, run };
}

/** A pop-up with a form in it: Cancel, and one button that does it. */
function FormPopUp({ title, action, busy, danger = false, pending, error, onClose, onDo, testId, children }: { title: string; action: string; busy: string; danger?: boolean; pending: boolean; error: string | null; onClose: () => void; onDo: () => void; testId: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <PopUp
      title={title}
      testId={testId}
      onClose={onClose}
      strip={
        <>
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={id} className={`btn ${danger ? "btn-danger" : "btn-main"}`} disabled={pending} aria-busy={pending}>
            {pending ? busy : action}
          </button>
        </>
      }
    >
      <form
        id={id}
        className="space-y-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          onDo();
        }}
      >
        {children}
        <Problem>{error}</Problem>
      </form>
    </PopUp>
  );
}

export function ChangeSchool({ school: s }: { school: StaffSchool }) {
  const ready = useInBrowser();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-small btn-plain" aria-label="Change about this school" disabled={!ready} onClick={() => setOpen(true)}>
        Change
      </button>
      {open && <ChangeForm school={s} onClose={() => setOpen(false)} />}
    </>
  );
}

function ChangeForm({ school: s, onClose }: { school: StaffSchool; onClose: () => void }) {
  const id = useId();
  const toast = useToast();
  const [name, setName] = useState(s.name);
  const [slug, setSlug] = useState(s.slug ?? "");
  const [domains, setDomains] = useState(domainsText(s.emailDomains));
  const [timeZone, setTimeZone] = useState(s.timeZone);
  const { error, pending, run } = useChange();
  return (
    <FormPopUp
      title="About this school"
      action="Save"
      busy="Saving…"
      testId="change-school"
      pending={pending}
      error={error}
      onClose={onClose}
      onDo={() =>
        run(
          () => saveSchool(s.id, { name, slug, domains, timeZone }),
          () => {
            toast({ message: "Saved." });
            onClose();
          },
        )
      }
    >
      <Field id={`${id}-name`} label="School name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      <Field id={`${id}-slug`} label="Sign-in page’s address (optional)" hint={slug && slug === s.slug ? `People open it at /at/${s.slug}` : s.slug ? "Links to the old address stop working." : "Small letters, numbers and dashes, such as lakeside-high. Without one, people sign in at the usual page."} maxLength={40} spellCheck={false} value={slug} onChange={(e) => setSlug(e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-domains`} label="School email ends in (optional)" placeholder="@oakridge.org" hint="With more than one, put a comma between them." value={domains} onChange={(e) => setDomains(e.target.value)} />
        <ZoneField id={`${id}-zone`} value={timeZone} onChange={setTimeZone} />
      </div>
    </FormPopUp>
  );
}

const MOST = 5 * 1024 * 1024;
const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** The signed privacy agreement: a PDF, and the day it was signed. The browser sends it itself, since it can be too big for the site. */
export function Agreement({ schoolId, name, agreement }: { schoolId: string; name: string; agreement: StaffSchool["agreement"] }) {
  const id = useId();
  const ready = useInBrowser();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(agreement?.on ?? "");
  const [file, setFile] = useState<File | null>(null);
  const { error, setError, pending, run } = useChange();
  const see = () =>
    run(
      async () => {
        const { data, error: e } = await createClient().rpc("staff_agreement", { p_school_id: schoolId });
        if (e || !data) return { error: e ? explain(e) : LOST };
        const bytes = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = agreement?.file ?? "agreement.pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return {};
      },
      () => {},
    );
  const save = () => {
    if (!file && !agreement) return setError("Choose the signed copy, a PDF.");
    if (file && file.size > MOST) return setError("That file is bigger than 5 MB. Save a smaller copy of the PDF, then try again.");
    run(
      async () => {
        const { error: e } = await createClient().rpc("staff_set_agreement", { p_school_id: schoolId, p_signed_on: on, p_file_name: file?.name ?? null, p_pdf: file ? await base64(file) : null });
        if (e) return { error: explain(e) };
        await agreementSaved();
        return {};
      },
      () => {
        toast({ message: "The agreement is saved." });
        setOpen(false);
        setFile(null);
      },
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span>{agreement ? <>Signed <LocalTime value={`${agreement.on}T12:00:00`} dateOnly /></> : "Not in yet"}</span>
      {agreement?.file && (
        <button type="button" className="btn btn-small btn-plain" disabled={!ready || pending} onClick={see}>
          Download it
        </button>
      )}
      <button type="button" className="btn btn-small btn-plain" disabled={!ready} onClick={() => setOpen(true)}>
        {agreement ? "Replace" : "Add the signed copy"}
      </button>
      {!open && <Problem>{error}</Problem>}
      {open && (
        <FormPopUp title={`Privacy agreement with ${name}`} action="Save" busy="Saving…" testId="agreement" pending={pending} error={error} onClose={() => setOpen(false)} onDo={save}>
          <p>The school signs it before any student is added. Only STEMwise staff can open it here.</p>
          <div>
            <label htmlFor={`${id}-file`} className="block font-semibold">
              Signed copy, a PDF up to 5 MB
            </label>
            <input id={`${id}-file`} type="file" accept="application/pdf" className="mt-1 block w-full" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <Field id={`${id}-on`} label="Day it was signed" type="date" required value={on} onChange={(e) => setOn(e.target.value)} />
        </FormPopUp>
      )}
    </div>
  );
}

export function InviteAdmin({ schoolId, name }: { schoolId: string; name: string }) {
  const id = useId();
  const ready = useInBrowser();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [made, setMade] = useState<{ email: string; words: string } | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const { error, setError, pending, run } = useChange();
  const close = () => {
    setOpen(false);
    setMade(null);
    setEmail("");
    setCopied(null);
    setError(null);
  };
  const make = () => {
    let code = "";
    run(
      async () => {
        const r = await inviteAdmin(schoolId, email);
        code = r.code ?? "";
        return r.error ? r : code ? {} : { error: LOST };
      },
      () => {
        const site = window.location.origin;
        setMade({
          email: email.trim(),
          words: `You’re invited to be an admin of ${name} on STEMwise.\n\n1. Make an account at ${site}/signup with ${email.trim()}, or sign in if you have one.\n2. Open ${site}/invite and enter this code: ${code}\n\nThe code works for 14 days.`,
        });
      },
    );
  };
  return (
    <>
      <button type="button" className="btn btn-small btn-plain" disabled={!ready} onClick={() => setOpen(true)}>
        + Invite an admin
      </button>
      {open && !made && (
        <FormPopUp title={`Invite an admin to ${name}`} action="Make the invitation" busy="Making it…" testId="invite-admin" pending={pending} error={error} onClose={close} onDo={make}>
          <Field id={`${id}-email`} label="Their email" type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} hint="STEMwise doesn’t email them. You get a message to send yourself." />
        </FormPopUp>
      )}
      {open && made && (
        <PopUp
          title="Send them this"
          testId="admin-invited"
          onClose={close}
          strip={
            <>
              <button type="button" className="btn btn-plain" onClick={close}>
                Done
              </button>
              <button
                type="button"
                className="btn btn-main"
                onClick={() =>
                  navigator.clipboard.writeText(made.words).then(
                    () => setCopied("yes"),
                    () => setCopied("no"),
                  )
                }
              >
                {copied === "yes" ? "Copied" : "Copy"}
              </button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <p className="rounded-lg border border-itemline bg-gray px-3 py-2.5 wrap-anywhere whitespace-pre-line" data-testid="invite-words">
              {made.words}
            </p>
            <p>This is the only time you’ll see the code. It works only for {made.email}.</p>
            <p role="status">{copied === "no" && "Your browser didn’t allow copying. Select the words and copy them yourself."}</p>
          </div>
        </PopUp>
      )}
    </>
  );
}

export function WaitingAdmins({ invited }: { invited: StaffSchool["invited"] }) {
  const ready = useInBrowser();
  const toast = useToast();
  const { error, pending, run } = useChange();
  if (invited.length === 0) return null;
  return (
    <div className="border-t border-itemline">
      <ul className="divide-y divide-slate-200">
        {invited.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2.5">
            <span className="min-w-0 wrap-anywhere">
              {i.email}, invited. The code works until <LocalTime value={i.until} monthDay />.
            </span>
            <button type="button" className="btn btn-small btn-plain" aria-label={`Cancel the invitation for ${i.email}`} disabled={!ready || pending} onClick={() => run(() => cancelAdminInvite(i.id), () => toast({ message: "The invitation is canceled." }))}>
              Cancel invitation
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <div className="px-4 pb-3">
          <Problem>{error}</Problem>
        </div>
      )}
    </div>
  );
}

export function TurnOff({ id: schoolId, name, people }: { id: string; name: string; people: number }) {
  const id = useId();
  const ready = useInBrowser();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const { error, pending, run } = useChange();
  return (
    <>
      <button type="button" className="btn btn-small btn-plain" disabled={!ready || !name} onClick={() => setOpen(true)}>
        Turn off…
      </button>
      {!name && <p className="text-slate-600">Give it a name first.</p>}
      {open && (
        <FormPopUp title={`Turn off ${name}?`} action="Turn off the school" busy="Turning off…" danger testId="turn-off-school" pending={pending} error={error} onClose={() => setOpen(false)} onDo={() => run(() => turnSchoolOff(schoolId, typed, reason), () => setOpen(false))}>
          <Message kind="warn" title={people === 1 ? "1 person won’t be able to sign in." : `${count(people, "person", "people")} won’t be able to sign in.`}>
            <p>Someone who’s also at another school keeps that one.</p>
          </Message>
          <p>Classes, work and grades are kept. You can turn the school back on.</p>
          <div>
            <label htmlFor={`${id}-why`} className="block font-semibold">
              Why
            </label>
            <textarea id={`${id}-why`} rows={2} required maxLength={500} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Field id={`${id}-name`} label={`To be sure, type ${name}`} required value={typed} onChange={(e) => setTyped(e.target.value)} />
        </FormPopUp>
      )}
    </>
  );
}

export function TurnOn({ id, name }: { id: string; name: string }) {
  const ready = useInBrowser();
  const toast = useToast();
  const { error, pending, run } = useChange();
  return (
    <div className="mt-2 space-y-2">
      <button
        type="button"
        className="btn btn-small btn-plain"
        disabled={!ready || pending}
        aria-busy={pending}
        onClick={async () => {
          if (await askConfirm({ message: `Turn ${name} back on? Everyone there can sign in again.`, action: "Turn it back on" })) run(() => turnSchoolOn(id), () => toast({ message: `${name} is on again.` }));
        }}
      >
        Turn it back on
      </button>
      <Problem>{error}</Problem>
    </div>
  );
}
