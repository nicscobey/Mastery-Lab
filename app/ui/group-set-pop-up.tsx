"use client";

import { useId, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { localInputToIso } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import { RadioRow } from "@/app/ui/radio-row";
import type { GroupKind, GroupSet } from "@/lib/groups";
import { saveGroupSet } from "@/lib/groups-actions";

// "New groups", and changing ones there are: the name, what they're for, and
// for teams students pick, how many on each and the last day to pick
// (docs/some-students-design.md §4). A day counts to its last minute.

const dayOf = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function GroupSetPopUp({ courseId, set, onClose, onSaved }: { courseId: string; /** Null: new ones. */ set: GroupSet | null; onClose: () => void; onSaved: (id: string, kind: GroupKind) => void }) {
  const id = useId();
  const [name, setName] = useState(set?.name ?? "");
  const [kind, setKind] = useState<GroupKind>(set?.kind ?? "tables");
  const [see, setSee] = useState(set?.studentsSee ?? true);
  const [size, setSize] = useState(set?.maxSize ?? 4);
  const [day, setDay] = useState(dayOf(set?.pickUntil ?? null));
  const [step, setStep] = useState<"what" | "teams">(set ? "teams" : "what");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teams = kind === "pick" && step === "teams";
  const goesOn = !set && kind === "pick" && step === "what";
  const ready = name.trim() !== "" && (!teams || day !== "");

  async function go() {
    if (!ready || busy) return;
    if (goesOn) return setStep("teams");
    setBusy(true);
    setError(null);
    try {
      const until = kind === "pick" ? localInputToIso(`${day}T23:59`) : null;
      const r = await saveGroupSet(courseId, { id: set?.id ?? null, name, kind, see: kind !== "list" && (kind === "pick" || see), size, until });
      if (r.error || !r.id) return setError(r.error ?? "That didn't save. Please try again.");
      onSaved(r.id, kind);
    } catch {
      setError("Couldn't reach STEMwise. Check your connection, then try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PopUp
      title={set ? `Change ${set.name}` : teams ? name.trim() : "New groups"}
      size="form"
      testId="group-set"
      onClose={onClose}
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={!set && step === "teams" ? () => setStep("what") : onClose}>
            {!set && step === "teams" ? "Back" : "Cancel"}
          </button>
          <button type="submit" form={id} className={primaryButtonClass} disabled={busy || !ready} aria-busy={busy}>
            {busy ? "Saving…" : set ? "Save" : kind === "list" ? "Make the list" : teams ? "Let students pick" : "Next"}
          </button>
        </>
      }
    >
      <form
        id={id}
        className="space-y-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        {(set || step === "what") && (
          <div>
            <label className="block font-semibold" htmlFor={`${id}-name`}>
              Name
            </label>
            <input id={`${id}-name`} className="box-input mt-1.5 w-full px-3" maxLength={80} placeholder="Lab tables, project teams…" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        {!set && step === "what" && (
          <div role="radiogroup" aria-labelledby={`${id}-for`}>
            <p id={`${id}-for`} className="font-semibold">
              What are they for?
            </p>
            <div className="mt-2 space-y-3">
              <RadioRow name={`${id}-kind`} checked={kind === "tables"} onChange={() => setKind("tables")} title="Tables or teams I make">
                Each student is in one. We can mix them for you.
              </RadioRow>
              <RadioRow name={`${id}-kind`} checked={kind === "pick"} onChange={() => setKind("pick")} title="Teams students pick">
                You set the size and the last day to pick, then place anyone left.
              </RadioRow>
              <RadioRow name={`${id}-kind`} checked={kind === "list"} onChange={() => setKind("list")} title="A list just for me">
                For giving some students extra help or a challenge. Students never see it, and one can be on many lists.
              </RadioRow>
            </div>
          </div>
        )}
        {teams && (
          <div className="flex flex-wrap gap-x-6 gap-y-4">
            <div>
              <label className="block font-semibold" htmlFor={`${id}-size`}>
                Most students on a team
              </label>
              <select id={`${id}-size`} className="box-input mt-1.5 px-2" value={size} onChange={(e) => setSize(Number(e.target.value))}>
                {[...new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, size])].sort((a, b) => a - b).map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold" htmlFor={`${id}-day`}>
                Last day to pick
              </label>
              <input id={`${id}-day`} type="date" className="box-input mt-1.5 px-2" value={day} onChange={(e) => setDay(e.target.value)} />
              <p className="mt-1 text-slate-600">Until 11:59 PM that day.</p>
            </div>
            <p className="basis-full text-slate-600">Students in every period see all the teams in theirs, and who is on them.</p>
          </div>
        )}
        {kind === "tables" && (
          <label className="flex items-center gap-3 border-t border-itemline pt-4 font-medium">
            <input type="checkbox" checked={see} onChange={(e) => setSee(e.target.checked)} />
            Students see who’s in their group
          </label>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </form>
    </PopUp>
  );
}
