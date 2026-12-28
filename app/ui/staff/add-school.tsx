"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { Field, Problem, ZoneField } from "@/app/ui/staff/fields";
import { staffSchoolPath } from "@/lib/paths";
import { addSchool } from "@/lib/staff-actions";

const LOST = "That didn’t save. Check your connection, then try again.";

/** "+ Add a school": an empty one. Then what it needs before it opens. */
export function AddSchool({ schools }: { schools: { id: string; name: string }[] }) {
  const id = useId();
  const ready = useInBrowser();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [domains, setDomains] = useState("");
  const [timeZone, setTimeZone] = useState("America/Los_Angeles");
  const [choicesFrom, setChoicesFrom] = useState("");
  const [practice, setPractice] = useState(false);
  const [added, setAdded] = useState<{ id: string; name: string; practice: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setAdded(null);
    setName("");
    setDomains("");
    setChoicesFrom("");
    setPractice(false);
    setError(null);
  };
  const add = () =>
    start(async () => {
      setError(null);
      const r = await addSchool({ name, domains, timeZone, choicesFrom, practice }).catch(() => ({ error: LOST, id: undefined }));
      if (r.error || !r.id) return setError(r.error ?? LOST);
      setAdded({ id: r.id, name: name.trim(), practice });
    });
  return (
    <>
      <button type="button" className="btn btn-main" disabled={!ready} onClick={() => setOpen(true)}>
        + Add a school
      </button>
      {open && !added && (
        <PopUp
          title="Add a school"
          testId="add-school"
          onClose={close}
          strip={
            <>
              <button type="button" className="btn btn-plain" onClick={close}>
                Cancel
              </button>
              <button type="submit" form={`${id}-form`} className="btn btn-main" disabled={pending} aria-busy={pending}>
                {pending ? "Adding…" : "Add the school"}
              </button>
            </>
          }
        >
          <form
            id={`${id}-form`}
            className="space-y-4 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <Field id={`${id}-name`} label="School name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${id}-domains`} label="School email ends in (optional)" placeholder="@oakridge.org" hint="People with this email belong to this school." value={domains} onChange={(e) => setDomains(e.target.value)} />
              <ZoneField id={`${id}-zone`} value={timeZone} onChange={setTimeZone} />
            </div>
            <div>
              <label htmlFor={`${id}-from`} className="block font-semibold">
                Start its choices from
              </label>
              <select id={`${id}-from`} className={inputClass} value={choicesFrom} onChange={(e) => setChoicesFrom(e.target.value)}>
                <option value="">STEMwise’s usual choices</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}’s choices
                  </option>
                ))}
              </select>
              <p className="mt-1 text-slate-600">Only settings, never people, classes or questions.</p>
            </div>
            <label className="flex min-h-8 items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={practice} onChange={(e) => setPractice(e.target.checked)} />
              <span>
                <span className="block font-semibold">This is a practice school</span>
                <span className="block text-slate-600">For trying things with made-up people. It opens right away, with no privacy agreement.</span>
              </span>
            </label>
            <Message kind="info">
              <p>
                This only makes an empty school. <strong>No one is invited or emailed.</strong>
              </p>
            </Message>
            <Problem>{error}</Problem>
          </form>
        </PopUp>
      )}
      {open && added && (
        <PopUp
          title={`${added.name} is added`}
          testId="school-added"
          onClose={close}
          strip={
            <>
              <button type="button" className="btn btn-plain" onClick={close}>
                Done
              </button>
              <button type="button" className="btn btn-main" onClick={() => router.push(staffSchoolPath(added.id))}>
                Open its page
              </button>
            </>
          }
        >
          <div className="space-y-4 text-sm">
            <p>Only STEMwise staff can see it. Do these on its page when you’re ready, in any order.</p>
            <ul className="divide-y divide-slate-200 rounded-lg border border-itemline">
              {[
                ...(added.practice ? [] : [["Privacy agreement", "The school signs it before any student is added."]]),
                ["First admin", "You get a code to give them. They set up the rest."],
                ["Name, logo and color", "The admin does this in Admin, under Your school."],
              ].map(([what, how]) => (
                <li key={what} className="px-3 py-2.5">
                  <span className="block font-semibold">{what}</span>
                  <span className="block text-slate-600">{how}</span>
                </li>
              ))}
            </ul>
            {!added.practice && (
              <Message kind="info">
                <p>The school opens when the agreement is in and an admin has joined. Until then, no student can be added.</p>
              </Message>
            )}
          </div>
        </PopUp>
      )}
    </>
  );
}
