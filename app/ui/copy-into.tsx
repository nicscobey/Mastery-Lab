"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { ChoiceList } from "@/app/ui/choice-list";
import { primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import { copyClass } from "@/lib/class-copy-actions";
import { askWho } from "@/lib/my-classes";
import { copyInPath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";

/** A class the teacher can copy into. */
export type IntoClass = { id: string; name: string; schoolYear: string; empty: boolean };
type What = { kind: "class" } | { kind: "unit"; id: string; title: string } | { kind: "item"; id: string; title: string };

/**
 * "Copy into…" on a past class, one of its units, or one thing in it: asks
 * which class. A class or a unit goes on to "Copy in a past class", where the
 * rest is chosen; one thing is copied straight away.
 */
export function CopyIntoButton({ from, what, into, admins, big = false, label = "Copy into…" }: { from: { id: string; name: string }; what: What; into: IntoClass[]; admins: string[]; big?: boolean; label?: string }) {
  const ready = useInBrowser();
  const [open, setOpen] = useState(false);
  const name = what.kind === "class" ? from.name : what.title;
  return (
    <>
      <button type="button" className={big ? smallPrimaryButtonClass : smallSecondaryButtonClass} disabled={!ready} onClick={() => setOpen(true)} aria-label={`Copy ${name} into another class`}>
        {label}
      </button>
      {open && <CopyInto from={from} what={what} name={name} into={into} admins={admins} onClose={() => setOpen(false)} />}
    </>
  );
}

function CopyInto({ from, what, name, into, admins, onClose }: { from: { id: string; name: string }; what: What; name: string; into: IntoClass[]; admins: string[]; onClose: () => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // An empty class with the same name is almost always the one.
  const own = from.name.replace(/, \d{4}–\d{2}$/, "");
  const list = [...into].sort((a, b) => Number(b.empty) - Number(a.empty) || Number(b.name === own) - Number(a.name === own) || b.schoolYear.localeCompare(a.schoolYear) || a.name.localeCompare(b.name));
  const [to, setTo] = useState<string | null>(list[0]?.id ?? null);
  const next = () =>
    start(async () => {
      if (!to) return;
      if (what.kind !== "item") return router.push(copyInPath(to, { from: from.id, unit: what.kind === "unit" ? what.id : null }));
      const r = await copyClass(from.id, to, { item: what.id, dates: true });
      if (r?.error) setError(r.error);
    });
  return (
    <PopUp
      title={`Copy ${name}`}
      size="question"
      onClose={onClose}
      testId="copy-into"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={busy || !to} onClick={next}>
            {what.kind !== "item" ? "Next" : busy ? "Copying…" : "Copy it"}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {list.length === 0 ? (
          <p className="font-semibold text-slate-900">You don’t have a class to copy it into yet.</p>
        ) : (
          <ChoiceList
            label="Into which class?"
            value={to}
            onChange={setTo}
            choices={list.map((c) => ({ value: c.id, label: `${c.name}, ${formatSchoolYear(c.schoolYear)}`, says: c.empty ? "New and empty" : "Already has things in it. The copy is added to them." }))}
          />
        )}
        {what.kind === "item" && list.length > 0 && <p>It goes in the unit with the same name, or a new one, hidden from students. Dates move to the same week of the new year.</p>}
        <p>
          Don’t see a class you teach? Only your school’s admin can make one and add you to it.{" "}
          {askWho(admins) && (
            <>
              Ask <b>{askWho(admins)}</b>.
            </>
          )}
        </p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}
