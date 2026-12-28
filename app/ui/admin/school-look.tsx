"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { inputClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { YOUR_SCHOOL } from "@/lib/paths";
import { saveSchoolLook } from "@/lib/school-actions";
import { SCHOOL_COLORS, colorFrom, colorName, firstLetter, logoPath, usedColor, type SchoolLook } from "@/lib/schools";

const SIDE = 256;

/** Any picture the browser can open, as a square PNG of at most 256 pixels, on clear. */
async function smallPng(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG may not say how big it is.
    const [w, h] = [img.naturalWidth || SIDE, img.naturalHeight || SIDE];
    const scale = SIDE / Math.max(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (SIDE - w * scale) / 2, (SIDE - h * scale) / 2, w * scale, h * scale);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Admin › Your school › Name and look: the names, the logo and one color, with what people will see beside it. */
export function SchoolLookForm({ look, name: savedName, shortName }: { look: SchoolLook; name: string; shortName: string }) {
  const id = useId();
  const router = useRouter();
  const ready = useInBrowser();
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(savedName);
  const [short, setShort] = useState(shortName);
  const [typed, setTyped] = useState((look.color ?? "").toUpperCase());
  // A new picture as a data URL, "" once it's removed, null while it's the saved one.
  const [logo, setLogo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pictureError, setPictureError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const color = typed.trim() ? colorFrom(typed) : null;
  const bad = typed.trim() !== "" && !color;
  const used = usedColor(color);
  const picture = logo ?? (look.logo ? logoPath(look.logo) : "");
  const mark = (size: number) => (
    <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-itemline bg-white font-bold" style={{ width: size, height: size, color: used, fontSize: size * 0.45 }}>
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={picture} alt="" className="size-full object-contain p-0.5" />
      ) : (
        firstLetter(name)
      )}
    </span>
  );

  const save = () =>
    start(async () => {
      setError(null);
      if (bad) return setError("That isn’t a color code. It looks like #6B1A2B.");
      const r = await saveSchoolLook({ name, short, color, logo: logo && logo.slice(logo.indexOf(",") + 1) });
      if (r.error) return setError(r.error);
      router.push(YOUR_SCHOOL);
    });

  return (
    <div className="grid items-start gap-4 text-sm lg:grid-cols-[minmax(0,1fr)_26rem]" data-testid="school-look">
      <div className="min-w-0 space-y-4">
        <Card title="Name">
          <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-name`} className="block font-semibold">
                School name
              </label>
              <input id={`${id}-name`} value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${id}-short`} className="block font-semibold">
                Short name, for phones
              </label>
              <input id={`${id}-short`} value={short} maxLength={40} autoComplete="off" onChange={(e) => setShort(e.target.value)} className={inputClass} />
            </div>
          </div>
        </Card>
        <Card title="Logo">
          <div className="flex flex-wrap items-center gap-4 px-4 py-4">
            {mark(76)}
            <div className="min-w-0 flex-1 basis-56">
              <p>A square picture works best. PNG, JPG or SVG.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  ref={file}
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml,image/webp"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Logo picture"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    setPictureError(null);
                    try {
                      setLogo(await smallPng(f));
                    } catch {
                      setPictureError("That picture couldn’t be opened. Try a PNG or JPG.");
                    }
                  }}
                />
                <button type="button" className="btn btn-small btn-plain" disabled={!ready} onClick={() => file.current?.click()}>
                  {picture ? "Choose another picture" : "Choose a picture"}
                </button>
                {picture && (
                  <button type="button" className="btn btn-small btn-plain" onClick={() => setLogo(look.logo ? "" : null)}>
                    Remove
                  </button>
                )}
              </div>
              {pictureError && (
                <p role="alert" className="mt-2 font-semibold text-red-800">
                  {pictureError}
                </p>
              )}
              <p className="mt-2 text-slate-600">With no logo, the school’s first letter shows.</p>
            </div>
          </div>
        </Card>
        <Card title="Color">
          <div className="space-y-3 px-4 py-4">
            <p id={`${id}-color`}>Used for the menu, headings, tables and main buttons.</p>
            <div className="flex flex-wrap gap-2.5" role="group" aria-labelledby={`${id}-color`}>
              {SCHOOL_COLORS.map((c) => {
                const on = c.value === color;
                return (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={c.name}
                    title={c.name}
                    aria-pressed={on}
                    className={`flex size-11 items-center justify-center rounded-lg text-white ${on ? "ring-2 ring-ink ring-offset-2" : ""}`}
                    style={{ background: c.value }}
                    onClick={() => setTyped(c.value.toUpperCase())}
                  >
                    {on && (
                      <svg viewBox="0 0 20 20" className="size-5 rounded bg-ink/70" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m4 10.5 4 4 8-9" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${id}-typed`} className="font-semibold">
                Or type your school’s color
              </label>
              <input id={`${id}-typed`} value={typed} maxLength={7} autoComplete="off" spellCheck={false} placeholder="#6B1A2B" aria-invalid={bad} onChange={(e) => setTyped(e.target.value)} className="box-input w-28 px-3" />
            </div>
            <div role="status">
              {bad ? (
                <Message kind="warn" title="That isn’t a color code">
                  <p>It looks like #6B1A2B. Your school’s website or office may have it.</p>
                </Message>
              ) : !color ? (
                <Message kind="info" title="No color yet">
                  <p>STEMwise’s navy is used until you pick one.</p>
                </Message>
              ) : used !== color ? (
                <Message kind="warn" title={`${colorName(color) ?? "This color"} is too light for white words`}>
                  <p>So STEMwise uses a darker shade of it. The logo keeps its own colors.</p>
                </Message>
              ) : (
                <Message kind="good" title="Easy to read">
                  <p>White words show clearly on this color.</p>
                </Message>
              )}
            </div>
          </div>
        </Card>
        {error && (
          <p role="alert" className="font-semibold text-red-800">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-main" disabled={!ready || saving} aria-busy={saving} onClick={save}>
            {saving ? "Saving…" : "Save changes"}
          </button>
          <Link href={YOUR_SCHOOL} className="btn btn-plain">
            Cancel
          </Link>
        </div>
      </div>
      <div className="min-w-0 space-y-4">
        <Card title="What people see">
          {/* A picture of the page: nothing in it can be pressed. */}
          <div className="space-y-3 px-4 py-4" data-testid="look-preview" data-color={used}>
            <div className="overflow-hidden rounded-lg border border-itemline" role="img" aria-label="The menu and a page in this color">
              <div className="flex min-h-56" aria-hidden="true">
                <div className="flex w-19 shrink-0 flex-col items-center gap-3 px-1.5 py-3" style={{ background: used }}>
                  {mark(38)}
                  <span className="w-full rounded-lg border-l-4 border-greenline bg-white py-2 text-center text-[13px] font-bold" style={{ color: used }}>
                    Home
                  </span>
                  <span className="py-1 text-center text-[13px] font-medium text-white">My Classes</span>
                </div>
                <div className="min-w-0 flex-1 p-3">
                  <p className="text-lg font-bold" style={{ color: used }}>
                    Home
                  </p>
                  <div className="mt-2 overflow-hidden rounded-lg border border-itemline">
                    <p className="px-3 py-1.5 font-semibold text-white" style={{ background: used }}>
                      Due this week
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                      <span>Molar mass problem set</span>
                      <span className="rounded-md px-3 py-1.5 font-semibold text-white" style={{ background: used }}>
                        Hand in
                      </span>
                    </div>
                  </div>
                  <p className="mt-3 font-semibold text-red-800">Late · 1 thing to hand in</p>
                </div>
              </div>
            </div>
            <p className="font-semibold">On the sign-in page</p>
            <div className="overflow-hidden rounded-lg border border-itemline" aria-hidden="true">
              <div className="flex items-center gap-2.5 px-3 py-2.5 text-white" style={{ background: used }}>
                {mark(32)}
                <span className="min-w-0 font-bold wrap-anywhere">{name || "Your school"}</span>
              </div>
              <p className="px-3 py-3 text-slate-700">Sign in with your school account</p>
            </div>
          </div>
        </Card>
        <Card title="What stays the same">
          <p className="px-4 py-3">The layout, the words, and warning colors such as red for late are the same at every school. That way Help always matches what people see.</p>
        </Card>
      </div>
    </div>
  );
}
