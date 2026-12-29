"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { isSignedOut } from "@/app/ui/labs/shell/signed-out";
import { NOT_REACHED } from "@/app/ui/reach";
import { useTransition } from "@/app/ui/use-transition";
import { useGoBack } from "@/app/ui/way";
import { saveLabReading } from "@/lib/lab-reading-actions";
import { MAX_POINTS, POINTS } from "@/lib/labs/investigation/constants";
import { NOTE_MAX, PROOF_CHOICES, pointsText, type Reading } from "@/lib/labs/investigation/scoring";
import { Panel, PanelBody, Say } from "./bits";

// Where a teacher reads a proof and gives it its points. What's picked and
// typed stays on the page until it's saved, whatever happens to the
// connection. `children`: the proof itself.

const WORTH: Record<string, string> = {
  "0": "Nothing here shows it",
  "1": "Says what they saw, or what the other substance would do, but not both",
  "2": "Says what the other substance would do, and what they saw instead",
};

/** A save with no answer: signed out, or no connection. */
const whyNot = async () => ((await isSignedOut()) ? "You’ve been signed out, so this isn’t saved. Sign in again in another tab, then come back here and save." : NOT_REACHED);

export function ReadProof({
  attemptId,
  activityId,
  backHref,
  first,
  saved,
  soFar,
  left,
  children,
}: {
  attemptId: string;
  activityId: string;
  /** For someone who came straight here; anyone else goes back the way they came. */ backHref: string;
  first: string;
  saved: Reading | null;
  soFar: number;
  /** Proofs waiting, besides this one. */ left: number;
  children: React.ReactNode;
}) {
  const [base, setBase] = useState(saved);
  const [points, setPoints] = useState<number | null>(saved?.points ?? null);
  const [note, setNote] = useState(saved?.note ?? "");
  const [message, setMessage] = useState<{ kind: "right" | "wrong"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const goBack = useGoBack(backHref);
  const id = useId();
  const changed = points !== (base?.points ?? null) || note.trim() !== (base?.note ?? "");

  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const save = (andNext: boolean) => {
    if (points === null) return setMessage({ kind: "wrong", text: "Choose how many points the proof earned." });
    start(async () => {
      setMessage(null);
      const r = (await saveLabReading(attemptId, activityId, base?.version ?? 0, points, note).catch(() => null)) ?? { error: await whyNot() };
      if ("error" in r) return setMessage({ kind: "wrong", text: r.error });
      setBase({ points: r.points, note: r.note, version: r.version, readAt: "" });
      setNote(r.note);
      if (andNext && r.next) return router.push(r.next);
      if (andNext) return goBack();
      setMessage({ kind: "right", text: `Saved. ${first} can see it now.` });
    });
  };

  return (
    <Panel title="Read the proof" aside={left > 0 && <span className="text-sm font-semibold">{left} more to read</span>} testId="read-proof">
      <PanelBody>
        {children}
        <fieldset>
          <legend className="text-base font-semibold text-slate-900">Points for the proof</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {PROOF_CHOICES.map((p) => (
              <label
                key={p}
                className={`flex min-h-11 min-w-14 cursor-pointer items-center justify-center rounded-lg border-[1.5px] px-3 text-lg font-semibold tabular-nums has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-navy ${points === p ? "border-navy bg-navy text-white" : "border-box bg-white hover:border-navy"}`}
              >
                <input type="radio" name={`${id}-points`} value={p} checked={points === p} onChange={() => setPoints(p)} className="sr-only" data-testid={`points-${p}`} />
                {p}
              </label>
            ))}
            <span className="self-center text-base text-slate-700">of {POINTS.proof}</span>
          </div>
          <dl className="mt-2 space-y-0.5 text-sm text-slate-700">
            {Object.entries(WORTH).map(([n, what]) => (
              <div key={n} className="flex gap-2">
                <dt className="w-3 shrink-0 font-semibold tabular-nums">{n}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </fieldset>
        <div>
          <label htmlFor={`${id}-note`} className="text-base font-semibold text-slate-900">
            Note to {first} <span className="font-normal text-slate-600">(optional)</span>
          </label>
          <textarea
            id={`${id}-note`}
            value={note}
            maxLength={NOTE_MAX}
            rows={3}
            onChange={(e) => setNote(e.target.value)}
            className="box-input mt-1 block w-full px-3 py-2 text-base"
            data-testid="proof-note"
          />
        </div>
        <p className="text-base text-slate-900" data-testid="new-total" aria-live="polite">
          {points === null
            ? `${pointsText(soFar)} of ${MAX_POINTS - POINTS.proof} points so far, without the proof.`
            : `Score: ${pointsText(soFar + points)} of ${MAX_POINTS} points.`}
        </p>
        {message && (
          <Say kind={message.kind} alert testId="reading-message">
            {message.text}
          </Say>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => save(true)} disabled={pending} aria-busy={pending} className="btn btn-main" data-testid="save-next">
            {pending ? "Saving…" : left > 0 ? "Save and read the next one" : "Save and go back"}
          </button>
          <button type="button" onClick={() => save(false)} disabled={pending || (!changed && base !== null)} className="btn btn-plain" data-testid="save-reading">
            {base && !changed ? "Saved" : "Save"}
          </button>
        </div>
      </PanelBody>
    </Panel>
  );
}
