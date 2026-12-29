"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { unlockMac } from "@/lib/mac-app-lock";
import { formatClock } from "@/lib/test-sitting";

// What covers a quiz or test when a student leaves (docs/assessments-design.md,
// decision 3): the one 5-second count, "You left the test" until a teacher
// lets them back in, and the way back to the questions after that.

function Cover({ title, heading, testId, children }: { title: string; heading: string; testId: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The first button, or the message itself, so a keyboard and a screen reader start here.
    (box.current?.querySelector<HTMLElement>("button") ?? box.current)?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-navy p-4" data-testid={testId}>
      <div ref={box} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby={`${testId}-heading`} aria-describedby={`${testId}-text`} className="pop-up my-auto w-full max-w-[480px] rounded-xl! border! space-y-3.5 px-5 py-6 text-center outline-none sm:p-8">
        <p className="text-sm text-slate-700">{title}</p>
        <h2 id={`${testId}-heading`} className="text-2xl font-semibold text-navy">
          {heading}
        </h2>
        {children}
      </div>
    </div>
  );
}

const Fact = ({ label, value, testId }: { label: string; value: string; testId: string }) => (
  <div className="rounded-lg bg-slate-100 p-3">
    <dt className="text-sm text-slate-700">{label}</dt>
    <dd className="mt-0.5 text-xl font-semibold text-slate-900 tabular-nums" data-testid={testId}>
      {value}
    </dd>
  </div>
);

const listed = (n: number[]) => `Question${n.length === 1 ? "" : "s"} ${n.length < 3 ? n.join(" and ") : `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`}`;

export function LockedOut({ title, kindWord, answered, unsaved = [], held = false, questions, left, onPreviewBack }: { title: string; kindWord: string; /** What the server has; null until it says. */ answered: number | null; /** Numbers of the questions whose answers it doesn't have. */ unsaved?: number[]; /** They were given after leaving, so they wait to be let in. */ held?: boolean; questions: number; left: number; /** The teacher's preview: nobody is there to let them in. */ onPreviewBack?: () => void }) {
  return (
    <Cover title={title} heading={`You left the ${kindWord}`} testId="test-locked">
      <p id="test-locked-text" className="text-base text-slate-900">
        Please speak with your teacher. They need to let you back in before you can continue.
      </p>
      <dl className="grid grid-cols-2 gap-2.5">
        <Fact label="Answers saved" value={answered === null ? "Checking…" : `${answered} of ${questions}`} testId="locked-answers" />
        <Fact label="Time left" value={formatClock(left)} testId="locked-time" />
      </dl>
      {unsaved.length > 0 && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="locked-unsaved">
          {listed(unsaved)} {unsaved.length === 1 ? "isn’t" : "aren’t"} saved.{" "}
          {held ? `We’ll send ${unsaved.length === 1 ? "it" : "them"} again when your teacher lets you back in.` : "We can’t reach the server. We’ll keep trying."} Keep this page open.
        </p>
      )}
      <p className="text-sm text-slate-700">The clock is still running. Stay on this page.</p>
      {onPreviewBack && (
        <div className="space-y-2 border-t border-itemline pt-3.5">
          <p className="text-sm text-slate-700">This is only a preview. A student would wait here for you.</p>
          <button type="button" onClick={onPreviewBack} className={primaryButtonClass}>
            Go on with the preview
          </button>
        </div>
      )}
    </Cover>
  );
}

export function LetBackInPage({ title, kindWord, left, busy, error, onContinue }: { title: string; kindWord: string; left: number; busy: boolean; error: string | null; onContinue: () => void }) {
  return (
    <Cover title={title} heading="Your teacher let you back in" testId="test-let-in">
      <p id="test-let-in-text" className="text-base text-slate-900">
        Your answers are still here. You have <strong className="tabular-nums">{formatClock(left)}</strong> left, and the clock is running.
      </p>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="button" disabled={busy} aria-busy={busy} onClick={onContinue} className={primaryButtonClass} data-testid="continue-test">
        {busy ? "Opening…" : error ? "Try again" : `Continue the ${kindWord}`}
      </button>
    </Cover>
  );
}

/** The full screen step after opening it again doesn't wait for ever. */
export function FullscreenLimit({ seconds, onOver }: { seconds: number; onOver: () => void }) {
  // Not the computer's clock: it can be changed while this counts.
  const [until] = useState(() => performance.now() + seconds * 1000);
  const [now, setNow] = useState(() => performance.now());
  const over = useRef(onOver);
  useEffect(() => {
    over.current = onOver;
  }, [onOver]);
  useEffect(() => {
    const t = setInterval(() => {
      setNow(performance.now());
      if (performance.now() >= until) over.current();
    }, 250);
    return () => clearInterval(t);
  }, [until]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <p className="mx-auto mt-3 max-w-md text-sm font-medium text-red-700" data-testid="fullscreen-limit">
      Press the button within <span className="tabular-nums">{left}</span> {left === 1 ? "second" : "seconds"}, or your teacher will have to let you in.
    </p>
  );
}

/** While the browser's own window for choosing a file is open. */
export function ChoosingFile({ title, kindWord, onReturn }: { title: string; kindWord: string; onReturn: () => void }) {
  return (
    <Cover title={title} heading="Choose your file" testId="test-choosing">
      <p id="test-choosing-text" className="text-base text-slate-900">
        The questions come back when you’ve chosen a file or pressed Cancel. The clock is still running.
      </p>
      <button type="button" onClick={onReturn} className={primaryButtonClass}>
        Go back to the {kindWord}
      </button>
    </Cover>
  );
}

/** Counts down to `until` (performance.now(), which changing the computer's clock doesn't move). */
export function SlipCount({ title, kindWord, until, onReturn }: { title: string; kindWord: string; until: number; onReturn: () => void }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const t = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(t);
  }, []);
  return (
    <Cover title={title} heading={`Come back to the ${kindWord}`} testId="test-slip">
      <p className="text-[56px] leading-none font-bold text-red-700 tabular-nums" role="timer" data-testid="slip-count">
        {Math.max(0, Math.ceil((until - now) / 1000))}
      </p>
      <p id="test-slip-text" className="text-base text-slate-900">
        Something else opened, or full screen closed. Come back before the count ends, or your teacher will have to let you in. This only works once.
      </p>
      <button type="button" onClick={onReturn} className={primaryButtonClass} data-testid="slip-return">
        Go back to the {kindWord}
      </button>
    </Cover>
  );
}

/**
 * In the Mac app, anywhere on the site but a quiz's or test's own page: no
 * attempt is open here, so the Mac isn't left locked (their sign-in ended, the
 * app reopened on Home). On that page, the page itself knows (below).
 */
export function UnlockMacElsewhere() {
  const path = usePathname();
  useEffect(() => {
    if (!/^\/tests\/[^/]+\/?$/.test(path)) void unlockMac();
  }, [path]);
  return null;
}

/** On a quiz's or test's page with no attempt open, in the Mac app: the Mac is unlocked. */
export function UnlockMac() {
  useEffect(() => void unlockMac(), []);
  return null;
}
