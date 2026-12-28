"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { askConfirm } from "@/app/ui/confirm";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import { Field, Problem } from "@/app/ui/staff/fields";
import { useToast } from "@/app/ui/toast";
import { count } from "@/lib/schools";
import type { StaffPerson } from "@/lib/staff";
import { addStaff, removeStaff } from "@/lib/staff-actions";

const LOST = "That didn’t save. Check your connection, then try again.";

export function AddStaff() {
  const id = useId();
  const ready = useInBrowser();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setEmail("");
    setError(null);
  };
  return (
    <>
      <button type="button" className="btn btn-main" disabled={!ready} onClick={() => setOpen(true)}>
        + Add someone
      </button>
      {open && (
        <PopUp
          title="Add someone to STEMwise staff"
          size="question"
          testId="add-staff"
          onClose={close}
          strip={
            <>
              <button type="button" className="btn btn-plain" onClick={close}>
                Cancel
              </button>
              <button type="submit" form={`${id}-form`} className="btn btn-main" disabled={pending} aria-busy={pending}>
                {pending ? "Adding…" : "Add"}
              </button>
            </>
          }
        >
          <form
            id={`${id}-form`}
            className="space-y-4 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                setError(null);
                const r = await addStaff(email).catch(() => ({ error: LOST }));
                if (r.error) return setError(r.error);
                toast({ message: "Added to STEMwise staff." });
                close();
              });
            }}
          >
            <p>Staff can add schools, invite admins and turn a school off. They never see students’ names, work or grades.</p>
            <Field id={`${id}-email`} label="The email they sign in with" type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
            <Problem>{error}</Problem>
          </form>
        </PopUp>
      )}
    </>
  );
}

export function StaffList({ people }: { people: StaffPerson[] }) {
  const ready = useInBrowser();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const remove = async (p: StaffPerson) => {
    if (!(await askConfirm({ message: `Remove ${p.name} from STEMwise staff? What they do at their own school stays the same.`, action: "Remove" }))) return;
    start(async () => {
      const r = await removeStaff(p.id).catch(() => ({ error: LOST }));
      setError(r.error ?? null);
      if (!r.error) toast({ message: `${p.name} isn’t staff anymore.` });
    });
  };
  return (
    <Card title={count(people.length, "person", "people")}>
      <ul className="divide-y divide-slate-200 text-sm" data-testid="staff-people">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
            <span className="w-44 font-semibold wrap-anywhere">{p.me ? `${p.name}, you` : p.name}</span>
            <span className="min-w-0 flex-1 basis-52 wrap-anywhere">{p.email}</span>
            <span className="text-slate-600">
              Since <LocalTime value={p.since} dateOnly />
            </span>
            {!p.me && (
              <button type="button" className="btn btn-small btn-plain" aria-label={`Remove ${p.name}`} disabled={!ready || pending} onClick={() => remove(p)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <div className="px-4 pb-3 text-sm">
          <Problem>{error}</Problem>
        </div>
      )}
    </Card>
  );
}
