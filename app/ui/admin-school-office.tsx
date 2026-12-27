"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { inputClass } from "@/app/ui/form-styles";
import { addOfficeStaff, removeOfficeStaff, saveSchoolOffice } from "@/lib/observers-actions";
import type { OfficeStaff, SchoolOffice } from "@/lib/observers-data";
import { OBSERVERS } from "@/lib/paths";

const said = (text: string | undefined) =>
  text && (
    <p role="alert" className="font-semibold text-red-800">
      {text}
    </p>
  );

/** Admin › School office: who may invite observers, and how people reach them (docs/observers-design.md). */
export function AdminSchoolOffice({ staff, office }: { staff: OfficeStaff[]; office: SchoolOffice }) {
  return (
    <div className="text-sm" data-testid="admin-school-office">
      <p className="px-4 py-3">
        The office invites observers: parents, guardians and tutors who follow a student. They see one page, with who follows whom. They can’t see grades, work or classes. Admins can do this too, on the{" "}
        <Link href={OBSERVERS} className="font-semibold text-brand-700 underline underline-offset-2">
          Observers page
        </Link>
        .
      </p>
      <Staff staff={staff} />
      <Reach office={office} />
    </div>
  );
}

function Staff({ staff }: { staff: OfficeStaff[] }) {
  const id = useId();
  const [state, action, pending] = useActionState(addOfficeStaff, {});
  const [error, setError] = useState<string>();
  const [removing, start] = useTransition();
  return (
    <>
      {staff.length > 0 && (
        <ul className="divide-y divide-slate-200 border-t border-itemline" aria-label="Office staff">
          {staff.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
              <span className="min-w-0 wrap-anywhere">
                <span className="font-semibold">{p.name ?? p.email}</span>
                {p.name ? <span className="text-slate-600"> · {p.email}</span> : <span className="text-slate-600"> · hasn’t signed in yet</span>}
              </span>
              <button
                type="button"
                className="btn btn-small btn-plain"
                aria-label={`Remove ${p.name ?? p.email}`}
                disabled={removing}
                onClick={async () => {
                  if (!(await askConfirm({ message: `Remove ${p.name ?? p.email} from the school office? They can’t invite observers or see the list anymore.`, action: "Remove" }))) return;
                  start(async () => setError((await removeOfficeStaff(p.id)).error));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <form action={action} className="space-y-2 border-t border-itemline px-4 py-3" noValidate key={state.added}>
        <label htmlFor={`${id}-email`} className="block font-semibold">
          Add office staff
        </label>
        <p className="text-slate-600">Their school email address. It works as soon as they sign in with it.</p>
        <div className="flex flex-wrap gap-2">
          <input id={`${id}-email`} name="email" type="email" autoComplete="off" placeholder="name@school.org" className="box-input min-w-0 flex-1 basis-60 px-3" />
          <button type="submit" className="btn btn-plain" disabled={pending} aria-busy={pending}>
            Add
          </button>
        </div>
        {state.added && <p role="status">{state.added} is added.</p>}
        {said(state.error ?? error)}
      </form>
    </>
  );
}

function Reach({ office }: { office: SchoolOffice }) {
  const id = useId();
  const [state, action, pending] = useActionState(saveSchoolOffice, {});
  const field = (name: "schoolName" | "phone" | "email", label: string, type: string, max: number) => (
    <div>
      <label htmlFor={`${id}-${name}`} className="block font-semibold">
        {label}
      </label>
      <input id={`${id}-${name}`} name={name} type={type} maxLength={max} autoComplete="off" defaultValue={office[name]} key={office[name]} className={inputClass} />
    </div>
  );
  return (
    <form action={action} className="space-y-3 border-t border-itemline px-4 py-4" noValidate>
      <h3 className="text-base font-bold">How people reach the office</h3>
      <p className="text-slate-600">Shown on the invitation letter, and on the sign-in page under “I can’t get in”.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {field("schoolName", "School name", "text", 120)}
        {field("phone", "Office phone", "tel", 60)}
        {field("email", "Office email", "email", 320)}
      </div>
      {said(state.error)}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn btn-main" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <span role="status">{state.saved && !pending && "Saved"}</span>
      </div>
    </form>
  );
}
