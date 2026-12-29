"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { reach } from "@/app/ui/reach";
import { testLivePath } from "@/lib/paths";
import { letStudentsBackIn } from "@/lib/test-live-actions";
import { letAllText, waitingLine, waitingText } from "@/lib/test-live";
import type { WaitingAssessment } from "@/lib/waiting";

// Students who left a quiz or test and can't see its questions until a
// teacher lets them back in: the red box on the live view, its pop-out and
// Home, and its "Let back in".

export type WaitingPerson = { attemptId: string; name: string; period?: string | null; line: string };

export function LetBackIn({ attemptIds, name, onLetIn, small = false }: { attemptIds: string[]; name?: string; onLetIn: (attemptIds: string[]) => void; small?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {error && (
        <span role="alert" className="text-sm text-red-800">
          {error}
        </span>
      )}
      <button
        type="button"
        disabled={busy}
        aria-label={name ? `Let ${name} back in` : undefined}
        className={`btn btn-main whitespace-nowrap ${small ? "btn-small" : ""}`}
        data-testid={name ? "let-back-in" : "let-all-back-in"}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await reach(letStudentsBackIn(attemptIds));
          setBusy(false);
          if (!r.ok) return setError(r.error);
          onLetIn(r.value);
          // They left again just before the click.
          if (r.value.length === 0) setError("They aren't on the page right now.");
        }}
      >
        {busy ? "Letting in…" : name ? "Let back in" : letAllText(attemptIds.length)}
      </button>
    </span>
  );
}

export function WaitingBox({ people, title, onLetIn, children }: { people: WaitingPerson[]; /** Which quiz or test, where there's more than one. */ title?: string; onLetIn: (attemptIds: string[]) => void; children?: React.ReactNode }) {
  if (people.length === 0) return null;
  return (
    <section className="rounded-xl border-2 border-red-700 bg-red-50 p-4" aria-label={title ? `${title}: ${waitingText(people.length)}` : waitingText(people.length)} data-testid="waiting-to-get-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-red-900">
          {title && `${title}: `}
          {waitingText(people.length)}
        </h2>
        {people.length > 1 && <LetBackIn attemptIds={people.map((p) => p.attemptId)} onLetIn={onLetIn} />}
      </div>
      <ul className="mt-3 divide-y divide-red-200">
        {people.map((p) => (
          <li key={p.attemptId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5" data-testid="waiting-student">
            <span className="min-w-0 flex-1 basis-48 text-sm">
              <span className="block text-base font-semibold text-slate-900">
                {p.name}
                {p.period && <span className="text-sm font-normal text-slate-600"> · {p.period}</span>}
              </span>
              <span className="text-slate-700 tabular-nums">{p.line}</span>
            </span>
            <LetBackIn attemptIds={[p.attemptId]} name={p.name} onLetIn={onLetIn} />
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}

const CHECK_MS = 10_000;

/** Home: one box for each quiz or test with someone waiting. Asks again every 10 seconds while one is open. */
export function HomeWaiting({ initial, watch }: { initial: { serverNow: string; tests: WaitingAssessment[] }; /** One of their quizzes or tests is open now. */ watch: boolean }) {
  const [state, setState] = useState(initial);
  const [now, setNow] = useState(() => Date.parse(initial.serverNow));
  const offset = useRef<number | null>(null);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    const sentAt = Date.now();
    const r = await fetch("/api/waiting", { redirect: "manual", cache: "no-store" }).catch(() => null);
    if (!r?.ok || mine !== asked.current) return;
    const next = (await r.json().catch(() => null)) as typeof initial | null;
    if (!next || mine !== asked.current) return;
    offset.current = Date.parse(next.serverNow) - (sentAt + Date.now()) / 2;
    setState(next);
  }, []);
  const waiting = state.tests.length > 0;
  useEffect(() => {
    if (!watch && !waiting) return;
    offset.current ??= Date.parse(initial.serverNow) - Date.now();
    const tick = setInterval(() => setNow(Date.now() + (offset.current ?? 0)), 1000);
    const again = setInterval(() => !document.hidden && void load(), CHECK_MS);
    const seen = () => !document.hidden && void load();
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearInterval(tick);
      clearInterval(again);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [watch, waiting, load, initial.serverNow]);
  if (!waiting) return null;
  const onLetIn = (ids: string[]) => {
    setState((s) => ({ ...s, tests: s.tests.map((t) => ({ ...t, students: t.students.filter((x) => !ids.includes(x.attemptId)) })).filter((t) => t.students.length > 0) }));
    void load();
  };
  return (
    <div className="mb-4 space-y-4" data-testid="home-waiting">
      {state.tests.map((t) => (
        <WaitingBox
          key={t.assessmentId}
          title={t.title}
          people={t.students.map((s) => ({ attemptId: s.attemptId, name: s.name, line: waitingLine(s, t.kind, now) }))}
          onLetIn={onLetIn}
        >
          <p className="mt-2 text-sm">
            <Link href={testLivePath(t.courseId, t.assessmentId)} className="font-semibold text-brand-700 underline underline-offset-2">
              Open the live view for {t.title}
            </Link>
          </p>
        </WaitingBox>
      ))}
    </div>
  );
}
