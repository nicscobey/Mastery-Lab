"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { num, parseScore } from "@/lib/grader";
import type { GroupMember } from "@/lib/grader-data";

// Under a group's score (docs/some-students-design.md §5): each student in it
// gets the same, unless the teacher gives one their own, or takes out someone
// who wasn't there.

export function GroupScores({
  members,
  nameOf,
  total,
  most,
  outOf,
  onOwn,
  onOut,
}: {
  members: GroupMember[];
  /** Their name, or "Student 2" with names hidden. */
  nameOf: (m: GroupMember) => string;
  /** The group's score; null until it has one. */
  total: number | null;
  most: number;
  outOf: number;
  onOwn: (id: string, own: number | null) => void;
  /** Says what went wrong, if anything. */
  onOut: (id: string, out: boolean) => Promise<string | null>;
}) {
  return (
    <div data-testid="group-scores">
      <ul className="divide-y divide-slate-200 rounded-lg border border-itemline">
        {members.map((m) => (
          <Member key={m.id} m={m} name={nameOf(m)} total={total} most={most} outOf={outOf} onOwn={onOwn} onOut={onOut} />
        ))}
      </ul>
      <p className="mt-2 text-sm text-slate-600">Your comments on the pages go to everyone in the group.</p>
    </div>
  );
}

function Member({ m, name, total, most, outOf, onOwn, onOut }: { m: GroupMember; name: string; total: number | null; most: number; outOf: number; onOwn: (id: string, own: number | null) => void; onOut: (id: string, out: boolean) => Promise<string | null> }) {
  // Open once they press Change, before a number is typed.
  const [own, setOwn] = useState(m.own !== null);
  const [text, setText] = useState(m.own === null ? "" : num(m.own));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const type = (value: string) => {
    setText(value);
    const r = parseScore(value, most);
    setError(r.ok ? null : r.message);
    if (r.ok) onOwn(m.id, r.value);
  };
  const out = (to: boolean) =>
    start(async () => {
      setError(await onOut(m.id, to));
    });
  const sub = m.out ? "Wasn’t part of it. It doesn’t count for them." : own ? "Has their own score" : "Same as the group";
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 text-sm" data-testid="group-member">
      <p className="min-w-0">
        <span className="block font-semibold">{name}</span>
        <span className="block text-slate-600">{sub}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {m.out ? (
          <button type="button" className={smallSecondaryButtonClass} disabled={busy} aria-label={`Put ${name} back`} onClick={() => out(false)}>
            Put back
          </button>
        ) : own ? (
          <>
            <label className="flex items-center gap-1.5">
              <input autoFocus={m.own === null} className="box-input w-[60px] px-2 text-right tabular-nums" inputMode="decimal" aria-label={`${name}’s score`} aria-invalid={error ? true : undefined} value={text} onChange={(e) => type(e.target.value)} />
              of {num(outOf)}
            </label>
            <button
              type="button"
              className={smallSecondaryButtonClass}
              aria-label={`Use the group’s score for ${name}`}
              onClick={() => {
                setOwn(false);
                setText("");
                setError(null);
                if (m.own !== null) onOwn(m.id, null);
              }}
            >
              Use the group’s
            </button>
          </>
        ) : (
          <>
            {total !== null && (
              <span className="font-semibold tabular-nums">
                {num(total)} of {num(outOf)}
              </span>
            )}
            <button type="button" className={smallSecondaryButtonClass} disabled={total === null || busy} title={total === null ? "Score the group first" : undefined} aria-label={`Change ${name}’s score`} onClick={() => setOwn(true)}>
              Change
            </button>
            <button type="button" className={smallSecondaryButtonClass} disabled={busy} aria-label={`${name} wasn’t there`} onClick={() => out(true)}>
              Wasn’t there
            </button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="basis-full text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}
