"use client";

import { useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { alertsState, type AlertsState } from "@/lib/test-live";

// Turning on test alerts (docs/redesign-phase-8-plan.md §8b, decision 15).
// The browser's permission prompt only ever opens from a click on "Turn on
// test alerts", never on page load. After allowing: a test notification and
// "Did you see it?" ("No" explains the computer's own settings). Blocked:
// how to unblock from the address bar.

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

async function turnOn(): Promise<AlertsState> {
  if (readPermission() === "unsupported") return "unsupported";
  const result = await Notification.requestPermission();
  listeners.forEach((l) => l());
  if (result === "granted") sendTestAlert();
  return alertsState(result);
}

/**
 * Where alerts are offered:
 * - "settings" (Profile): always shown, with "Send a test alert" once on.
 * - "live" (top of the live view): only while alerts aren't on.
 * - "assigned" (after a first assign): only while never asked, and until "Not now".
 */
export function TestAlertsSetup({ variant }: { variant: "settings" | "live" | "assigned" }) {
  const state = useAlertsState();
  const [checking, setChecking] = useState(false);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const dismissed = useSyncExternalStore(
    () => () => {},
    () => window.localStorage.getItem(OFFERED_KEY) === "1",
    () => true,
  );
  const [hidden, setHidden] = useState(false);

  if (variant === "live" && state === "on" && !checking) return null;
  if (variant === "assigned" && (state !== "ask" || dismissed || hidden)) return null;

  async function onTurnOn() {
    setBusy(true);
    const next = await turnOn();
    setBusy(false);
    window.localStorage.setItem(OFFERED_KEY, "1");
    if (next === "on") {
      setChecking(true);
      setHelp(false);
    }
  }

  function onSendTest() {
    if (sendTestAlert()) {
      setChecking(true);
      setHelp(false);
    }
  }

  const tone =
    variant === "settings"
      ? "space-y-3 px-5 py-4 text-sm"
      : `space-y-3 rounded-xl border px-5 py-4 text-sm ${state === "blocked" ? "border-red-200 bg-red-50" : "border-brand-200 bg-brand-50"}`;

  return (
    <section className={tone} data-testid={`test-alerts-${variant}`} aria-label="Test alerts">
      {state === "unsupported" && (
        <p className="text-slate-700">
          This browser can&rsquo;t show desktop alerts. The live view still shows who needs a look, and its tab title
          counts new alerts.
        </p>
      )}

      {state === "ask" && (
        <>
          <p className="text-slate-800">
            <span className="font-semibold">Get an alert when a student leaves a test</span>, even when you&rsquo;re in
            another tab or app. Your browser will ask you to allow notifications.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void onTurnOn()} disabled={busy} className={primaryButtonClass}>
              Turn on test alerts
            </button>
            {variant === "assigned" && (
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

      {state === "blocked" && (
        <>
          <p className="font-semibold text-red-800">Alerts are blocked for this site.</p>
          <p className="text-slate-700">
            To unblock: click the icon at the left of the address bar (site settings), set{" "}
            <span className="font-medium">Notifications</span> to <span className="font-medium">Allow</span>, then
            reload this page.
          </p>
        </>
      )}

      {state === "on" && !checking && variant === "settings" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-slate-700">Test alerts are on in this browser.</p>
          <button type="button" onClick={onSendTest} className={secondaryButtonClass}>
            Send a test alert
          </button>
        </div>
      )}

      {state === "on" && checking && (
        <div className="space-y-3" data-testid="alerts-did-you-see">
          <p className="font-semibold text-slate-900">We sent a test alert. Did you see it?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setChecking(false)} className={primaryButtonClass}>
              Yes
            </button>
            <button type="button" onClick={() => setHelp(true)} className={secondaryButtonClass}>
              No
            </button>
          </div>
          {help && <SystemHelp />}
        </div>
      )}
    </section>
  );
}

function SystemHelp() {
  return (
    <div className="space-y-2 rounded-lg bg-white px-4 py-3 text-slate-700" data-testid="alerts-help">
      <p>Your browser allowed it, so your computer may be holding alerts back:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <span className="font-medium">Mac:</span> System Settings → Notifications → Google Chrome (or Microsoft Edge):
          turn on Allow notifications. Also turn off Focus (Control Center → Focus).
        </li>
        <li>
          <span className="font-medium">Windows:</span> Settings → System → Notifications: turn on notifications and
          Google Chrome (or Microsoft Edge). Also turn off Do not disturb.
        </li>
      </ul>
      <p>Then press Send a test alert again.</p>
    </div>
  );
}
