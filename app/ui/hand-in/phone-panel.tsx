"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { SomeoneElse } from "@/app/ui/someone-else";
import { fromByteaHex } from "@/lib/hand-in/bytes";
import { startHandInPhone, stopHandInPhone, type PhoneCode } from "@/lib/hand-in-phone-actions";

// "Use your phone" on the computer (docs/hand-in-grader-calendar-design.md):
// a QR code and a short code for 15 minutes. Photos the phone sends are
// picked up here every few seconds and added to the draft.

export type PhonePage = {
  id: string;
  photo: Uint8Array;
  thumb: Uint8Array;
  width: number | null;
  height: number | null;
  sharpness: number | null;
  brightness: number | null;
};

const POLL_MS = 2500;

/** The answer when the check of who is signed in refuses (lib/whose-page.ts). */
const SOMEONE_ELSE = "someone-else";

/** One call to the phone handoff's route (app/api/hand-in-phone); null when it didn't work (the next poll tries again). */
async function phoneCall(body: Record<string, string>): Promise<unknown> {
  try {
    const res = await fetch("/api/hand-in-phone", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409) return SOMEONE_ELSE;
    if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Photos the phone sent that aren't in the draft yet (up to 4 at a time). */
export async function claimPhonePages(assignmentId: string, /** Whose page this is. */ me: string): Promise<PhonePage[]> {
  const data = await phoneCall({ action: "claim", assignmentId, me });
  if (!Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).flatMap((r) => {
    try {
      return [
        {
          id: String(r.id),
          photo: fromByteaHex(String(r.photo)),
          thumb: fromByteaHex(String(r.thumb)),
          width: r.width === null ? null : Number(r.width),
          height: r.height === null ? null : Number(r.height),
          sharpness: r.sharpness === null ? null : Number(r.sharpness),
          brightness: r.brightness === null ? null : Number(r.brightness),
        },
      ];
    } catch {
      return [];
    }
  });
}

export async function dropPhonePage(id: string): Promise<void> {
  await phoneCall({ action: "drop", id });
}

export function PhonePanel({ assignmentId, me, onPage, onClose, note = "It works for 15 minutes, and stops once you hand in. No sign-in on the phone." }: { /** A period's hand-in, or a submitted quiz or test (its attempt). */ assignmentId: string; /** Whose page this is. */ me: string; onPage: (page: PhonePage) => void; onClose: () => void; note?: string }) {
  const [phone, setPhone] = useState<PhoneCode | null>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  /** Refused by the check of who is signed in. */
  const [notMine, setNotMine] = useState(false);
  const [received, setReceived] = useState(0);
  const [origin, setOrigin] = useState("");
  const onPageRef = useRef(onPage);
  useEffect(() => {
    onPageRef.current = onPage;
  }, [onPage]);

  /** Shows a new code and its QR, or why there isn't one. */
  const show = async (r: Awaited<ReturnType<typeof startHandInPhone>>) => {
    if (!r.phone) {
      setNotMine(r.someoneElse === true);
      setError(r.error ?? "Couldn't make a code. Try again.");
      return;
    }
    const link = `${window.location.origin}/h/${r.phone.token}`;
    setOrigin(window.location.host);
    setSvg(await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0f172a", light: "#ffffff" } }));
    setPhone(r.phone);
  };
  const make = () => startHandInPhone(assignmentId, me).then(show);

  // A code when the panel opens; it stops when the panel closes.
  useEffect(() => {
    void startHandInPhone(assignmentId, me).then(show);
    return () => {
      void stopHandInPhone(assignmentId, me);
    };
  }, [assignmentId, me]);

  // Pick up the phone's photos while the page is in view.
  useEffect(() => {
    if (!phone) return;
    let stopped = false;
    const tick = async () => {
      if (stopped || document.visibilityState === "hidden") return;
      const pages = await claimPhonePages(assignmentId, me);
      if (stopped) return;
      pages.forEach((p) => onPageRef.current(p));
      if (pages.length) setReceived((n) => n + pages.length);
      const data = await phoneCall({ action: "state", assignmentId, me });
      if (!stopped) setNotMine(data === SOMEONE_ELSE);
      if (!stopped && data && (data as { live: boolean; waiting: number }).live === false && (data as { waiting: number }).waiting === 0) setLive(false);
    };
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [phone, assignmentId, me]);

  return (
    <section aria-labelledby="phone-heading" className="space-y-3 panel p-4" data-testid="phone-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="phone-heading" className="text-sm font-semibold text-slate-900">
          Take the photos with your phone
        </h3>
        <button type="button" className={secondaryButtonClass} onClick={onClose} data-testid="phone-panel-close">
          Stop using the phone
        </button>
      </div>
      {notMine ? (
        <SomeoneElse so="your phone’s photos don’t come here" then="press Use your phone again" mine="page" />
      ) : error ? (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {error}
        </p>
      ) : !phone ? (
        <p className="text-sm text-slate-600">Making a code…</p>
      ) : !live ? (
        <div className="space-y-2">
          <p className="text-sm text-slate-800" role="status" data-testid="phone-code-stopped">
            The code stopped (they work for up to 15 minutes).
          </p>
          <button type="button" className={secondaryButtonClass} onClick={() => {
            setError(null);
            setLive(true);
            void make();
          }}>
            Make a new code
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-6">
          {svg && (
            <div
              className="size-44 shrink-0 rounded-lg border border-slate-200 p-1"
              role="img"
              aria-label="QR code: scan it with your phone's camera"
              // The QR code library's own SVG, from the link above.
              dangerouslySetInnerHTML={{ __html: svg }}
              data-testid="phone-qr"
            />
          )}
          <div className="space-y-2 text-sm text-slate-800">
            <p>Scan the code with your phone&rsquo;s camera, then take a photo of each page.</p>
            <p>
              Or on your phone go to <strong>{origin}/h</strong> and type
            </p>
            <p className="font-mono text-3xl font-semibold tracking-widest text-slate-900" data-testid="phone-short-code">
              {phone.code}
            </p>
            <p className="text-slate-600">
              {note}
            </p>
            <p role="status" className="font-medium text-emerald-700" data-testid="phone-received">
              {received > 0 ? `${received} ${received === 1 ? "page" : "pages"} from your phone` : "Waiting for your phone…"}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
