"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { KindTag } from "@/app/ui/kind-tag";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import type { GroupSet } from "@/lib/groups";
import type { ListWork } from "@/lib/list-work";
import { giveWork } from "@/lib/who-actions";
import { shortNames, students as count, type Kid } from "@/lib/who";
import { shownKind } from "@/lib/lessons/kind";

// "Give these 5 some work" on a list (docs/some-students-design.md §4). Work
// the period has already goes to them at once. Work it doesn't have yet opens
// its Periods & dates with these students chosen, to set the dates.

export function GiveListWork({ courseId, set, period, kids, work, onClose }: { courseId: string; set: GroupSet; period: { id: string; label: string }; kids: Kid[]; work: ListWork[]; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const on = kids.filter((k) => !set.left.includes(k.id));
  const shown = work.filter((w) => w.title.toLowerCase().includes(find.trim().toLowerCase()));

  async function give(w: ListWork) {
    setBusy(w.key);
    setError(null);
    try {
      const r = await giveWork(courseId, w.kind, w.assignmentId!, on.map((k) => k.id), true);
      if (r.error) return setError(r.error);
      toast({ message: `${w.title} is given to ${count(on.length)}.` });
      onClose();
      router.refresh();
    } catch {
      setError("Couldn't reach STEMwise. Check your connection, then try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <PopUp
      title={`Give ${set.name} some work`}
      size="form"
      testId="give-list-work"
      onClose={onClose}
      strip={
        <button type="button" className={secondaryButtonClass} onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="space-y-4 text-sm">
        <p>
          For {shortNames(on.map((k) => k.name))}, in {period.label}. Students can’t tell there’s a list.
        </p>
        {work.length > 8 && <input type="search" className="box-input w-full px-3" aria-label="Find work" placeholder="Find work by name…" value={find} onChange={(e) => setFind(e.target.value)} />}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
        {work.length === 0 ? (
          <p className="text-slate-600">This class has no practice, assessments, hand-ins, videos, lessons or labs yet. Add some in Units.</p>
        ) : (
          <ul className="divide-y divide-itemline border-y border-itemline">
            {shown.map((w) => (
              <li key={w.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <KindTag kind={shownKind(w)} testKind={w.testKind} />
                <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{w.title}</span>
                {w.assignmentId ? (
                  <button type="button" className={smallPrimaryButtonClass} disabled={busy !== null} aria-busy={busy === w.key} aria-label={`Give ${w.title}`} onClick={() => void give(w)}>
                    {busy === w.key ? "Giving…" : "Give"}
                  </button>
                ) : (
                  <Link href={w.href} className={smallSecondaryButtonClass} aria-label={`Set dates for ${w.title}`}>
                    Set dates
                  </Link>
                )}
              </li>
            ))}
            {shown.length === 0 && <li className="py-3 text-slate-600">Nothing with that name.</li>}
          </ul>
        )}
        <p className="text-slate-600">“Give” uses the dates {period.label} has already. Students who have it keep it.</p>
      </div>
    </PopUp>
  );
}
