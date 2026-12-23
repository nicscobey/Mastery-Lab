"use client";

import { useEffect, useRef, useState } from "react";
import { CropChoice } from "@/app/ui/hand-in/crop-choice";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { questionsText } from "@/lib/answer-files";
import { toByteaHex } from "@/lib/hand-in/bytes";
import { HEIC_MESSAGE, isImageFile, PageFileError, prepareImage } from "@/lib/hand-in/image";
import { phoneClient, type PhoneInfo } from "@/lib/hand-in/phone-db";
import { pageProblem, problemText, RETAKE_TIP } from "@/lib/hand-in/sharpness";

// The phone's page for a hand-in (docs/hand-in-grader-calendar-design.md,
// "Computer: scan a QR code … phone photos appear on the computer"). No
// sign-in: it shows only the student's first name and the hand-in's title.
// Each photo gets the same checks as on the computer; a sharp one is sent
// to the student's computer, which adds it to their draft. A blurry or dark
// one stays here, marked, to take again.

type Shot = {
  key: string;
  url: string;
  state: "checking" | "sending" | "sent" | "problem" | "error";
  message?: string;
  cropped?: boolean;
};

export function PhoneHandIn({ token, info }: { token: string; info: PhoneInfo }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [pages, setPages] = useState(info.pages);
  const [crop, setCrop] = useState(true);
  const [stopped, setStopped] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const minutesLeft = Math.max(0, Math.ceil((Date.parse(info.expiresAt) - now) / 60_000));
  const expired = minutesLeft <= 0;
  const room = info.maxPages - pages;

  const update = (key: string, change: Partial<Shot>) => setShots((s) => s.map((x) => (x.key === key ? { ...x, ...change } : x)));

  const add = (list: FileList | null) => {
    for (const file of [...(list ?? [])]) {
      const key = crypto.randomUUID();
      const url = URL.createObjectURL(file);
      setShots((s) => [...s, { key, url, state: "checking" }]);
      queue.current = queue.current.then(async () => {
        if (!isImageFile(file)) {
          update(key, { state: "error", message: "That isn't a photo. Take a picture of the page." });
          return;
        }
        try {
          const p = await prepareImage(file, { crop });
          const thumbUrl = URL.createObjectURL(p.thumb);
          const problem = pageProblem(p, info.photoCheck);
          if (problem) {
            update(key, { url: thumbUrl, state: "problem", message: problemText(problem, 0).replace(/\. Retake page 0$/, ". Take it again.") });
            return;
          }
          update(key, { url: thumbUrl, state: "sending", cropped: p.cropped });
          const [photo, thumb] = await Promise.all([p.photo.arrayBuffer(), p.thumb.arrayBuffer()]);
          const { data, error } = await phoneClient().rpc("add_hand_in_phone_page", {
            p_token: token,
            p_page: { width: p.width, height: p.height, sharpness: p.sharpness, brightness: p.brightness },
            p_photo: toByteaHex(new Uint8Array(photo)),
            p_thumb: toByteaHex(new Uint8Array(thumb)),
          });
          if (error) {
            if (error.code === "55000") setStopped("This code has stopped working. Make a new one on your computer.");
            const m = /^mastery_lab: (.+)$/.exec(error.message);
            update(key, { state: "error", message: m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) + "." : "That photo didn't send. Check your connection and take it again." });
            return;
          }
          setPages(Number(data));
          update(key, { state: "sent" });
        } catch (e) {
          update(key, { state: "error", message: e instanceof PageFileError ? (e.message === HEIC_MESSAGE ? HEIC_MESSAGE : e.message) : "That photo couldn't be opened. Take it again." });
        }
      });
    }
  };

  const problems = shots.filter((s) => s.state === "problem").length;
  const sent = shots.filter((s) => s.state === "sent").length;

  return (
    <div className="space-y-4" data-testid="phone-hand-in">
      <div className="space-y-1 text-center">
        <p className="text-sm text-slate-600">Taking photos for {info.firstName}</p>
        <h1 className="page-title" data-testid="phone-title">
          {info.title}
        </h1>
        {info.questions && <p className="font-medium text-slate-900">Take a photo of each page with {questionsText(info.questions).replace(/^Q/, "q")}</p>}
        <p className="text-sm text-slate-600" data-testid="phone-pages">
          {pages} of {info.maxPages} pages · {expired ? "this code has stopped" : `code works for ${minutesLeft} more ${minutesLeft === 1 ? "minute" : "minutes"}`}
        </p>
      </div>

      {stopped || expired ? (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="phone-stopped">
          {stopped ?? "This code has stopped working. Make a new one on your computer."}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <button type="button" className={`${primaryButtonClass} w-full justify-center`} disabled={room <= 0} onClick={() => camera.current?.click()} data-testid="phone-take">
            Take photo
          </button>
          <button type="button" className={`${secondaryButtonClass} w-full justify-center`} disabled={room <= 0} onClick={() => files.current?.click()} data-testid="phone-choose">
            Choose photos
          </button>
          <CropChoice crop={crop} onChange={setCrop} />
          {room <= 0 && <p className="text-center text-sm text-slate-700">That&rsquo;s {info.maxPages} pages, the most you can add.</p>}
          <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} data-testid="phone-camera-input" />
          <input ref={files} type="file" accept="image/jpeg,image/png,image/heic,image/heif,.heic,.heif" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} data-testid="phone-file-input" />
        </div>
      )}

      {shots.length > 0 && (
        <ol className="grid grid-cols-2 gap-3" aria-label="Photos">
          {shots.map((s, i) => (
            <li key={s.key} className={`overflow-hidden rounded-lg border-2 bg-white ${s.state === "problem" || s.state === "error" ? "border-red-500" : "border-slate-200"}`} data-testid="phone-shot" data-state={s.state}>
              {/* eslint-disable-next-line @next/next/no-img-element -- the photo just taken, on this phone */}
              <img src={s.url} alt={`Photo ${i + 1}`} className="aspect-square w-full bg-slate-100 object-contain" />
              <p className={`px-2 py-1.5 text-xs ${s.state === "problem" || s.state === "error" ? "font-medium text-red-700" : "text-slate-700"}`}>
                {s.state === "checking" ? "Checking…" : s.state === "sending" ? "Sending…" : s.state === "sent" ? (s.cropped ? "✓ On your computer · cropped to the page" : "✓ On your computer") : s.message}
              </p>
            </li>
          ))}
        </ol>
      )}
      {problems > 0 && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="phone-tip">
          {RETAKE_TIP}
        </p>
      )}
      {sent > 0 && (
        <p className="text-center text-sm text-slate-700" role="status">
          {info.questions ? "Your pages are on your computer. Check there that each one says Saved." : "Your pages are on your computer. Hand in from there when you’re done."}
        </p>
      )}
    </div>
  );
}
