"use client";

import { useState, useSyncExternalStore } from "react";
import { useInBrowser } from "@/app/ui/local-time";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { alertsBrowser, alertsOutcome, alertsState, type AlertsBrowser, type AlertsOutcome, type AlertsState } from "@/lib/test-live";

// Turning on test alerts (docs/redesign-phase-8-plan.md §8b, decision 15).
// The browser's permission prompt only ever opens from a click on "Turn on
// test alerts", never on page load: requestPermission() is the first thing the
// click does (Safari only shows its prompt from a click, with nothing awaited
// before it). Every click ends in something visible: the test alert and "Did
// you see it?", or what is blocking alerts with steps for this browser
// (including Safari's "Allow websites to ask…" setting, which makes Safari
// answer without asking).

type Permission = NotificationPermission | "unsupported";

const listeners = new Set<() => void>();
let watching = false;

function readPermission(): Permission {
  return typeof window === "undefined" || typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!watching && typeof navigator !== "undefined" && navigator.permissions?.query) {
    watching = true;
    void navigator.permissions
      .query({ name: "notifications" as PermissionName })
      .then((status) => {
        status.onchange = () => listeners.forEach((l) => l());
      })
      .catch(() => {});
  }
  return () => listeners.delete(listener);
}

/** The browser's notification permission, kept current (the server render says "default"). */
export function useAlertsState(): AlertsState {
  const permission = useSyncExternalStore(subscribe, readPermission, () => "default" as Permission);
  return alertsState(permission);
}

const OFFERED_KEY = "stemwise.testAlertsOffered";

/** Sends the sample notification; clicking it brings this page to the front. */
export function sendTestAlert() {
  if (readPermission() !== "granted") return false;
  const n = new Notification("STEMwise test alert", {
    body: "This is how an alert looks when a student leaves a test or loses connection.",
    tag: "stemwise-test-alert",
  });
  n.onclick = () => {
    window.focus();
    n.close();
  };
  return true;
}

/**
 * Asks the browser. Must run straight from the click: no await before it.
 * Passing the callback too covers Safaris that answer only through it.
 */
function askPermission(): Promise<AlertsOutcome> {
  const startedAt = performance.now();
  const answer = new Promise<NotificationPermission>((resolve, reject) => {
    const promise = Notification.requestPermission(resolve);
    if (promise) promise.then(resolve, reject);
  });
  return answer.then((result) => {
    listeners.forEach((l) => l());
    return alertsOutcome(result, performance.now() - startedAt, Notification.permission);
  });
}

/**
 * Where alerts are offered:
 * - "settings" (Profile): always shown, with "Send a test alert" once on.
 * - "live" (top of the live view): only while alerts aren't on.
 * - "assigned" (after a first assign): only while never asked, and until "Not now";
 *   once clicked it stays until the result has been shown.
 */
export function TestAlertsSetup({ variant }: { variant: "settings" | "live" | "assigned" }) {
  const state = useAlertsState();
  const [checking, setChecking] = useState(false);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<AlertsOutcome | null>(null);
  const [acted, setActed] = useState(false);
  const dismissed = useSyncExternalStore(
    () => () => {},
    () => window.localStorage.getItem(OFFERED_KEY) === "1",
    () => true,
  );
  const browser = useSyncExternalStore(
    () => () => {},
    () => alertsBrowser(navigator.userAgent),
    () => "other" as AlertsBrowser,
  );
  const [hidden, setHidden] = useState(false);
  // The server can't know the browser's permission, so this card can change size (or go) once it does.
  const inBrowser = useInBrowser();

  if (variant === "live" && state === "on" && !checking && !acted) return null;
  if (variant === "assigned" && !acted && (state !== "ask" || dismissed || hidden)) return null;
  if (variant === "assigned" && hidden) return null;

  function onTurnOn() {
    if (!window.isSecureContext) return finish("insecure");
    if (typeof Notification === "undefined") return finish("unsupported");
    let request: Promise<AlertsOutcome>;
    try {
      request = askPermission();
    } catch {
      return finish("error");
    }
    setActed(true);
    setBusy(true);
    request.then(
      (next) => {
        if (next === "on") sendTestAlert();
        finish(next);
      },
      () => finish("error"),
    );
  }

  function finish(next: AlertsOutcome) {
    setActed(true);
    setBusy(false);
    window.localStorage.setItem(OFFERED_KEY, "1");
    setOutcome(next);
    setHelp(false);
    setChecking(next === "on");
  }

  function onSendTest() {
    if (sendTestAlert()) {
      setChecking(true);
      setHelp(false);
    }
  }

  // What to show: a click's own result first, then the browser's current permission.
  const shown: AlertsOutcome | AlertsState =
    outcome && outcome !== "on" && !(state === "on" && outcome !== "unsupported") ? outcome : state;
  const red = shown === "blocked" || shown === "not_asked" || shown === "error" || shown === "insecure";

  const tone =
    variant === "settings"
      ? "space-y-3 px-5 py-4 text-sm"
      : `space-y-3 rounded-xl border px-5 py-4 text-sm ${red ? "border-red-200 bg-red-50" : "border-brand-200 bg-brand-50"}`;

  const turnOnButton = (label: string) => (
    <button type="button" onClick={onTurnOn} disabled={busy} className={primaryButtonClass}>
      {busy ? "Waiting for your browser…" : label}
    </button>
  );

  return (
    <section className={tone} data-testid={`test-alerts-${variant}`} data-alerts={shown} data-drawing={inBrowser ? undefined : ""} aria-label="Test alerts">
      <div aria-live="polite" className="space-y-3">
        {shown === "unsupported" && (
          <p className="text-slate-700">
            This browser can&rsquo;t show desktop alerts. The live view still shows who needs a look, and its tab title
            counts new alerts. Chrome, Edge, Safari and Firefox on a computer can show them.
          </p>
        )}

        {shown === "insecure" && (
          <p className="text-slate-700" data-testid="alerts-problem">
            <span className="font-semibold text-red-800">Alerts need a secure address.</span> Open STEMwise at its
            https:// address (not an http:// or network address), then turn alerts on again.
          </p>
        )}

        {shown === "ask" && (
          <>
            <p className="text-slate-800">
              <span className="font-semibold">Get an alert when a student leaves an assessment</span>, even when you&rsquo;re in
              another tab or app. Your browser will ask you to allow notifications.
            </p>
            <div className="flex flex-wrap gap-2">
              {turnOnButton("Turn on test alerts")}
              {variant === "assigned" && !busy && (
                <button
                  type="button"
                  onClick={() => {
                    window.localStorage.setItem(OFFERED_KEY, "1");
                    setHidden(true);
                  }}
                  className={secondaryButtonClass}
                >
                  Not now
                </button>
              )}
            </div>
          </>
        )}

        {shown === "dismissed" && (
          <>
            <p className="text-slate-800" data-testid="alerts-problem">
              <span className="font-semibold">The browser&rsquo;s question closed without an answer.</span> Click below
              and choose <span className="font-medium">Allow</span> when it asks.
            </p>
            <div>{turnOnButton("Try again")}</div>
          </>
        )}

        {(shown === "not_asked" || shown === "blocked" || shown === "error") && (
          <div className="space-y-2" data-testid="alerts-problem">
            <p className="font-semibold text-red-800">
              {shown === "blocked"
                ? "Alerts are blocked for this site."
                : shown === "not_asked"
                  ? "Your browser answered without asking you, so alerts are still off."
                  : "Your browser couldn’t turn on alerts."}
            </p>
            <BrowserSteps browser={browser} blocked={shown === "blocked"} />
            <div>{turnOnButton("Try again")}</div>
          </div>
        )}

        {shown === "on" && !checking && variant === "settings" && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-slate-700">Test alerts are on in this browser.</p>
            <button type="button" onClick={onSendTest} className={secondaryButtonClass}>
              Send a test alert
            </button>
          </div>
        )}

        {shown === "on" && checking && (
          <div className="space-y-3" data-testid="alerts-did-you-see">
            <p className="font-semibold text-slate-900">We sent a test alert. Did you see it?</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setChecking(false);
                  setActed(false);
                }}
                className={primaryButtonClass}
              >
                Yes
              </button>
              <button type="button" onClick={() => setHelp(true)} className={secondaryButtonClass}>
                No
              </button>
            </div>
            {help && <SystemHelp browser={browser} />}
          </div>
        )}
      </div>
    </section>
  );
}

const BROWSER_NAME: Record<AlertsBrowser, string> = {
  safari: "Safari",
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
  firefox: "Firefox",
  other: "your browser",
};

/** How to let this site ask (or allow it), in this browser. */
/**
 * Private windows never show notifications: Safari answers without asking,
 * Chrome and Edge refuse after a moment, Firefox refuses. Said first, since
 * it's the one cause no setting fixes.
 */
const PRIVATE_NOTE: Record<AlertsBrowser, string | null> = {
  safari:
    "Private windows can’t show alerts. If this is a Private window, open a normal window and sign in there.",
  chrome:
    "Incognito windows can’t show alerts. If this is an Incognito window, open a normal window and sign in there.",
  edge: "InPrivate windows can’t show alerts. If this is an InPrivate window, open a normal window and sign in there.",
  firefox:
    "Private windows can’t show alerts. If this is a private window, open a normal window and sign in there.",
  other: null,
};

function BrowserSteps({ browser, blocked }: { browser: AlertsBrowser; blocked: boolean }) {
  // Safari's private windows answer without asking, so its note goes with that message (not "blocked").
  const privateNote = browser === "safari" && blocked ? null : PRIVATE_NOTE[browser];
  return (
    <div className="space-y-2 rounded-lg bg-white px-4 py-3 text-slate-700" data-testid="alerts-steps" data-browser={browser}>
      {privateNote && (
        <p className="font-medium text-slate-900" data-testid="alerts-private">
          {privateNote}
        </p>
      )}
      {browser === "safari" ? (
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            In the menu bar, choose <span className="font-medium">Safari → Settings…</span>, then{" "}
            <span className="font-medium">Websites → Notifications</span>.
          </li>
          <li>
            At the bottom, turn on{" "}
            <span className="font-medium">Allow websites to ask for permission to send notifications</span>.
          </li>
          <li>
            If this site is in the list, set it to <span className="font-medium">Allow</span>.
          </li>
          <li>Reload this page and click Try again.</li>
        </ol>
      ) : browser === "chrome" || browser === "edge" ? (
        <ol className="list-decimal space-y-1 pl-5">
          {!blocked && (
            <li>
              Look for a crossed-out bell at the right end of the address bar. If it&rsquo;s there, click it and choose{" "}
              <span className="font-medium">Allow</span>.
            </li>
          )}
          <li>
            Otherwise click the icon at the left end of the address bar, open{" "}
            <span className="font-medium">{browser === "edge" ? "Permissions for this site" : "Site settings"}</span>, and
            set <span className="font-medium">Notifications</span> to <span className="font-medium">Allow</span>.
          </li>
          {!blocked && (
            <li>
              If sites can&rsquo;t ask at all: {browser === "edge" ? "Settings → Cookies and site permissions" : "Settings → Privacy and security → Site settings"}{" "}
              → Notifications → let sites ask to send notifications.
            </li>
          )}
          <li>Reload this page and click Try again.</li>
        </ol>
      ) : browser === "firefox" ? (
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Click the icon at the left end of the address bar and clear <span className="font-medium">Send notifications: Blocked</span>.
          </li>
          <li>
            If sites can&rsquo;t ask at all: Settings → Privacy &amp; Security → Permissions → Notifications → Settings…,
            and untick <span className="font-medium">Block new requests asking to allow notifications</span>.
          </li>
          <li>Reload this page and click Try again.</li>
        </ol>
      ) : (
        <p>Open this site&rsquo;s settings in your browser, set Notifications to Allow, then reload and try again.</p>
      )}
      <p className="text-xs text-slate-500">
        Your computer can also hold alerts back: on a Mac, System Settings → Notifications → {BROWSER_NAME[browser]} →
        Allow notifications; on Windows, Settings → System → Notifications.
      </p>
    </div>
  );
}

function SystemHelp({ browser }: { browser: AlertsBrowser }) {
  const name = browser === "other" ? "your browser" : BROWSER_NAME[browser];
  return (
    <div className="space-y-2 rounded-lg bg-white px-4 py-3 text-slate-700" data-testid="alerts-help">
      <p>Your browser allowed it, so your computer may be holding alerts back:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <span className="font-medium">Mac:</span> System Settings → Notifications → {name}: turn on Allow
          notifications. Also turn off Focus (Control Center → Focus).
        </li>
        <li>
          <span className="font-medium">Windows:</span> Settings → System → Notifications: turn on notifications and{" "}
          {name}. Also turn off Do not disturb.
        </li>
      </ul>
      <p>Then press Send a test alert again.</p>
    </div>
  );
}
