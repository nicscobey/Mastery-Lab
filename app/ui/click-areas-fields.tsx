"use client";

import { useId, useRef, useState } from "react";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { AreaShapes } from "@/app/ui/picture-pins";
import type { PictureActions } from "@/app/ui/picture-text-field";
import { NO_FORM } from "@/lib/choices-answer";
import { pictureFileProblem } from "@/lib/picture-shrink";
import { areaTop, LIMITS, type Area, type ClickSpec, type Point } from "@/lib/placed-answers";

// Click the picture, in the question editor: the picture, and the right areas
// drawn on it (a box, an oval, or an outline of points). Labels are optional.

type Shape = Area["shape"];
type Marked = Area & { key: number };
type Drag = { from: Point; index: number; was: Area; what: "new" | "move" | number };

const SHAPES: [Shape, string][] = [["box", "Box"], ["oval", "Oval"], ["outline", "Outline"]];
const round = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** From one corner to the other, whichever way it was dragged. */
const span = (a: Point, b: Point) => ({ x: round(Math.min(a[0], b[0])), y: round(Math.min(a[1], b[1])), w: round(Math.abs(a[0] - b[0])), h: round(Math.abs(a[1] - b[1])) });
const corners = (a: Area): Point[] => (a.shape === "outline" ? a.points : [[a.x, a.y], [a.x + a.w, a.y], [a.x + a.w, a.y + a.h], [a.x, a.y + a.h]]);

function moved(a: Area, dx: number, dy: number): Area {
  const all = corners(a);
  // Stops at the picture's edges, keeping its shape.
  const x = Math.min(100 - Math.max(...all.map((p) => p[0])), Math.max(-Math.min(...all.map((p) => p[0])), dx));
  const y = Math.min(100 - Math.max(...all.map((p) => p[1])), Math.max(-Math.min(...all.map((p) => p[1])), dy));
  return a.shape === "outline" ? { ...a, points: a.points.map((p): Point => [round(p[0] + x), round(p[1] + y)]) } : { ...a, x: round(a.x + x), y: round(a.y + y) };
}

export function ClickFields({ initial, pictures, onPicture }: { initial: ClickSpec | null; pictures: PictureActions; onPicture: (id: string | null) => void }) {
  const id = useId();
  const [pictureId, setPictureId] = useState<string | null>(initial?.picture ?? null);
  const [areas, setAreas] = useState<Marked[]>(() => (initial?.areas ?? []).map((a, key) => ({ ...a, key })));
  const [every, setEvery] = useState(initial?.every ?? false);
  const [shape, setShape] = useState<Shape>("box");
  const [on, setOn] = useState<number | null>(null);
  /** An outline being drawn, point by point. */
  const [points, setPoints] = useState<Point[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const last = useRef(areas.length);
  const drag = useRef<Drag | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const picture = pictureId ? pictures.pictures[pictureId] : undefined;

  const choose = (file: File | undefined) => {
    if (!file) return;
    const problem = pictureFileProblem(file);
    const added = problem ? null : pictures.add(file);
    setNote(problem);
    if (!added) return;
    if (pictureId) {
      pictures.forget(pictureId);
      if (areas.length) setNote("The right areas are from the last picture. Check that they still fit.");
    }
    setPictureId(added);
    onPicture(added);
  };

  const at = (e: React.PointerEvent): Point => {
    const r = box.current!.getBoundingClientRect();
    return [round(clamp(((e.clientX - r.left) / r.width) * 100)), round(clamp(((e.clientY - r.top) / r.height) * 100))];
  };
  const change = (index: number, to: Area) => setAreas((all) => all.map((a, i) => (i === index ? ({ ...to, label: a.label, key: a.key } as Marked) : a)));
  const full = areas.length >= LIMITS.areas;

  const finish = () => {
    if (points.length >= 3 && !full) {
      setAreas([...areas, { shape: "outline", points, label: null, key: (last.current += 1) }]);
      setOn(areas.length);
    }
    setPoints([]);
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = at(e);
    const handle = (e.target as Element).closest("[data-handle]")?.getAttribute("data-handle");
    if (on !== null && areas[on] && handle != null) {
      drag.current = { from: p, index: on, was: areas[on], what: Number(handle) };
    } else {
      const inner = (e.target as Element).closest("[data-area]")?.getAttribute("data-area");
      if (inner != null && points.length === 0) {
        setOn(Number(inner));
        drag.current = { from: p, index: Number(inner), was: areas[Number(inner)], what: "move" };
      } else if (full) {
        setNote(`A question can have up to ${LIMITS.areas} right areas.`);
        return;
      } else if (shape === "outline") {
        setOn(null);
        setPoints((all) => (all.length < LIMITS.outline ? [...all, p] : all));
        return;
      } else {
        const fresh: Area = { shape, x: p[0], y: p[1], w: 0, h: 0 };
        drag.current = { from: p, index: areas.length, was: fresh, what: "new" };
        setAreas([...areas, { ...fresh, label: null, key: (last.current += 1) }]);
        setOn(areas.length);
      }
    }
    e.preventDefault();
    box.current?.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = at(e);
    if (d.what === "move") return change(d.index, moved(d.was, p[0] - d.from[0], p[1] - d.from[1]));
    if (d.was.shape === "outline") return change(d.index, { ...d.was, points: d.was.points.map((x, i) => (i === d.what ? p : x)) });
    // From the corner across from the one that's held.
    const still = d.what === "new" ? d.from : corners(d.was)[(d.what + 2) % 4];
    change(d.index, { ...d.was, ...span(still, p) });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const a = areas[d.index];
    // A click that marked nothing.
    if (a && a.shape !== "outline" && (a.w < 0.5 || a.h < 0.5)) {
      if (d.what === "new") {
        setAreas(areas.filter((_, i) => i !== d.index));
        setOn(null);
        setNote("Drag on the picture to mark an area.");
        return;
      }
      change(d.index, d.was);
    }
    setNote(null);
  };
  const remove = (index: number) => {
    setAreas(areas.filter((_, i) => i !== index));
    setOn(null);
  };
  const nudge = (e: React.KeyboardEvent, index: number) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    const a = areas[index];
    // With Shift, the size.
    if (e.shiftKey && a.shape !== "outline") change(index, { ...a, w: round(Math.min(100 - a.x, Math.max(0.5, a.w + by[0]))), h: round(Math.min(100 - a.y, Math.max(0.5, a.h + by[1]))) });
    else change(index, moved(a, by[0], by[1]));
  };

  return (
    <div className="space-y-4" data-testid="click-fields">
      <input type="hidden" name="spec" value={JSON.stringify({ picture: pictureId, areas: areas.map((a) => ({ ...a, key: undefined })), every })} />
      <input
        ref={input}
        type="file"
        form={NO_FORM}
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
        data-testid="click-picture-input"
      />
      {!pictureId ? (
        <div className="rounded-lg border-[1.5px] border-dashed border-box p-6 text-center" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
          <p className="font-medium text-slate-900">The picture students click</p>
          <p className="mt-0.5 text-sm text-slate-500">A map, a diagram, a table or a photo.</p>
          <button type="button" className={`${secondaryButtonClass} mt-3`} onClick={() => input.current?.click()}>
            Choose a picture
          </button>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Shape of the next area" className="flex gap-2">
                {SHAPES.map(([s, label]) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={shape === s}
                    onClick={() => {
                      setShape(s);
                      setPoints([]);
                    }}
                    className={`${secondaryButtonClass} ${shape === s ? "bg-gray outline-2 outline-navy" : ""}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button type="button" className={`${secondaryButtonClass} ml-auto`} onClick={() => input.current?.click()}>
                Change picture
              </button>
            </div>
            <div
              ref={box}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              className="relative cursor-crosshair touch-none overflow-hidden rounded-lg border border-slate-300 bg-slate-100 select-none"
              style={{ aspectRatio: `${picture?.width ?? 4} / ${picture?.height ?? 3}` }}
              data-testid="click-picture"
            >
              {picture?.url && (
                // eslint-disable-next-line @next/next/no-img-element -- a local or signed link to the picture
                <img src={picture.url} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full" />
              )}
              <AreaShapes areas={areas} on={on} />
              {/* What's grabbed: each area, then the corners of the one being changed. */}
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
                {areas.map((a, i) => (
                  <polygon key={a.key} points={corners(a).map((p) => p.join(",")).join(" ")} fill="transparent" data-area={i} className="cursor-move" />
                ))}
                {points.length > 0 && <polyline points={points.map((p) => p.join(",")).join(" ")} className="fill-accent-500/30 stroke-navy" strokeWidth={3} vectorEffect="non-scaling-stroke" />}
              </svg>
              {areas.map((a, i) => {
                const [x, y] = areaTop(a);
                return (
                  <span key={a.key} className="pointer-events-none absolute rounded-md border-[1.5px] border-accent-700 bg-white px-1.5 text-sm font-semibold text-slate-900" style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, ${y > 8 ? "-100%" : "0"})` }}>
                    {i + 1}
                  </span>
                );
              })}
              {on !== null && areas[on] && corners(areas[on]).map(([x, y], i) => <span key={i} data-handle={i} className="absolute size-4 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border-2 border-white bg-navy" style={{ left: `${x}%`, top: `${y}%` }} data-testid="area-corner" />)}
              {points.map(([x, y], i) => (
                <span key={i} className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-navy" style={{ left: `${x}%`, top: `${y}%` }} />
              ))}
              {picture?.status === "uploading" && <span className="absolute right-2 bottom-2 rounded bg-white px-2 py-0.5 text-sm font-medium text-slate-700">Uploading…</span>}
            </div>
            {points.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                <span>
                  {points.length} {points.length === 1 ? "point" : "points"}. Click around the area.
                </span>
                <button type="button" className={secondaryButtonClass} disabled={points.length < 3} onClick={finish}>
                  Finish outline
                </button>
                <button type="button" className={secondaryButtonClass} onClick={() => setPoints(points.slice(0, -1))}>
                  Take back a point
                </button>
              </div>
            ) : (
              <p className="text-sm text-slate-500">
                {shape === "outline" ? "Click around an area, point by point, then choose Finish outline." : "Drag on the picture to mark an area. Drag a corner to change its size."}
              </p>
            )}
            {picture?.status === "failed" && (
              <p role="alert" className="text-sm text-red-700">
                {picture.problem ?? "That picture didn't upload. Check your connection and try again."}{" "}
                {!picture.problem && (
                  <button type="button" onClick={() => pictures.retry(pictureId)} className="font-medium underline">
                    Retry
                  </button>
                )}
              </p>
            )}
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Describe it</span> <span className="text-slate-500">for students who can&rsquo;t see it. Don&rsquo;t give the answer away.</span>
              <input type="text" form={NO_FORM} maxLength={300} value={picture?.alt ?? ""} onChange={(e) => pictures.setAlt(pictureId, e.target.value)} className={inputClass} />
            </label>
          </div>
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-medium text-slate-700">Right areas</h3>
              {areas.length === 0 && <p className="mt-1 text-sm text-slate-500">None yet. Mark one on the picture.</p>}
              <ul className="mt-2 space-y-2">
                {areas.map((a, i) => (
                  <li key={a.key} className={`flex items-center gap-2 rounded-lg p-2 ${on === i ? "border-2 border-navy" : "border border-slate-300"}`} data-testid="right-area">
                    <button
                      type="button"
                      onClick={() => setOn(i)}
                      onFocus={() => setOn(i)}
                      onKeyDown={(e) => nudge(e, i)}
                      aria-label={`Area ${i + 1}. Arrow keys move it; with Shift, they change its size.`}
                      className="flex size-9 shrink-0 items-center justify-center rounded-md border-[1.5px] border-accent-700 font-semibold text-slate-900"
                    >
                      {i + 1}
                    </button>
                    <input
                      aria-label={`Label for area ${i + 1}`}
                      placeholder="Add a label (optional)"
                      form={NO_FORM}
                      value={a.label ?? ""}
                      maxLength={LIMITS.label}
                      onFocus={() => setOn(i)}
                      onChange={(e) => setAreas(areas.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                      className={`${inputClass} !mt-0 min-w-0 flex-1`}
                    />
                    <button type="button" aria-label={`Remove area ${i + 1}`} title={`Remove area ${i + 1}`} onClick={() => remove(i)} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100">
                      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M4 4l8 8M12 4l-8 8" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            {areas.length > 1 && (
              <fieldset className="space-y-2 text-sm text-slate-700">
                <legend className="mb-1 font-medium">A student is right when they click</legend>
                {([[false, "Any one of these areas"], [true, "Every area, one pin each"]] as const).map(([v, label]) => (
                  <label key={label} className="flex items-center gap-2">
                    <input type="radio" name={`${id}-every`} form={NO_FORM} checked={every === v} onChange={() => setEvery(v)} className="size-4 accent-brand-600" />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}
            <p className="text-sm text-slate-500">After they answer, students see this shading and their own click. A label shows then too, if you add one.</p>
          </div>
        </div>
      )}
      {note && (
        <p role="alert" className="text-sm text-amber-900">
          {note}
        </p>
      )}
    </div>
  );
}
