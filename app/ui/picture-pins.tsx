"use client";

import { useEffect, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { areaTop, type Area, type Point } from "@/lib/placed-answers";
import type { ShownPicture } from "@/lib/question-pictures";

// Click the picture (docs/review/question-types.md, part 7): the picture,
// closer or whole, and the student's pins. After it's marked, the right areas
// are shaded (see-through) with their labels, beside "Your click". There are
// no arrows and no directions to the right area.

const ZOOMS = [1, 1.5, 2, 3, 4];

/** The right areas over the picture; `on` is the one being changed (the teacher's page). */
export function AreaShapes({ areas, on = null }: { areas: Area[]; on?: number | null }) {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
      {areas.map((a, i) => {
        const look = { className: on === i ? "fill-accent-500/40 stroke-navy" : "fill-accent-500/30 stroke-accent-700", strokeWidth: 3, vectorEffect: "non-scaling-stroke" as const };
        return a.shape === "box" ? (
          <rect key={i} x={a.x} y={a.y} width={a.w} height={a.h} {...look} />
        ) : a.shape === "oval" ? (
          <ellipse key={i} cx={a.x + a.w / 2} cy={a.y + a.h / 2} rx={a.w / 2} ry={a.h / 2} {...look} />
        ) : (
          <polygon key={i} points={a.points.map((p) => p.join(",")).join(" ")} {...look} />
        );
      })}
    </svg>
  );
}

const tag = "rounded-md border-[1.5px] bg-white px-1.5 text-sm font-semibold whitespace-nowrap text-slate-900";
const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n * 1000) / 1000));

export function PicturePins({
  picture,
  own = true,
  pins,
  most,
  onChange,
  disabled,
  marks,
  areas,
}: {
  /** False on the teacher's page. */
  own?: boolean;
  picture: ShownPicture | undefined;
  pins: Point[];
  /** How many pins the question takes. */
  most: number;
  onChange: (pins: Point[]) => void;
  disabled: boolean;
  /** Once it's marked: each pin right or wrong. */
  marks: boolean[] | null;
  areas: Area[] | null;
}) {
  const [zoom, setZoom] = useState(0);
  const view = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLButtonElement>(null);
  /** What's in the middle of the view, to keep it there while the zoom changes. */
  const middle = useRef<Point>([50, 50]);
  // The part of the picture in view, in percent: for the small map on phones.
  const [seen, setSeen] = useState({ x: 0, y: 0, w: 100, h: 100 });
  const look = () => {
    const v = view.current;
    if (!v) return;
    const pct = (part: number, all: number) => (all ? (part / all) * 100 : 0);
    const now = { x: pct(v.scrollLeft, v.scrollWidth), y: pct(v.scrollTop, v.scrollHeight), w: pct(v.clientWidth, v.scrollWidth), h: pct(v.clientHeight, v.scrollHeight) };
    middle.current = [now.x + now.w / 2, now.y + now.h / 2];
    setSeen(now);
  };
  const go = (step: number) => {
    // Closer goes to the last pin when there is one.
    if (step > zoom && pins.length) middle.current = pins[pins.length - 1];
    setZoom(step);
  };
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.scrollLeft = (middle.current[0] / 100) * v.scrollWidth - v.clientWidth / 2;
    v.scrollTop = (middle.current[1] / 100) * v.scrollHeight - v.clientHeight / 2;
  }, [zoom]);

  const [width, height] = [picture?.width ?? 4, picture?.height ?? 3];
  if (!picture?.url) {
    return (
      <p className="mt-3 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-slate-700" role="alert" data-testid="question-picture-failed">
        The picture didn&rsquo;t load. Reload the page.
      </p>
    );
  }
  const put = (p: Point) => {
    if (most === 1) return onChange([p]);
    if (pins.length < most) onChange([...pins, p]);
  };
  const at = (e: React.MouseEvent): Point | null => {
    const r = box.current?.getBoundingClientRect();
    return r && r.width && r.height ? [clamp(((e.clientX - r.left) / r.width) * 100), clamp(((e.clientY - r.top) / r.height) * 100)] : null;
  };
  const left = most - pins.length;
  const hint = disabled
    ? null
    : most === 1
      ? pins.length
        ? "Click somewhere else to move your pin."
        : "Click the picture to drop your pin."
      : left > 0
        ? `${pins.length} of ${most} pins placed. Click the picture to drop ${left === 1 ? "the last one" : "the next one"}.`
        : `All ${most} pins are placed. To move one, take it off first.`;
  return (
    <div className="mt-3">
      <div className="overflow-hidden rounded-lg border-[1.5px] border-box">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-300 bg-gray px-2 py-1.5">
          <button type="button" className={secondaryButtonClass} disabled={zoom === 0} onClick={() => go(zoom - 1)} aria-label="Zoom out">
            <span aria-hidden="true">−</span>
          </button>
          <span className="w-12 text-center text-sm font-semibold text-slate-800" data-testid="picture-zoom">
            {ZOOMS[zoom] * 100}%
          </span>
          <button type="button" className={secondaryButtonClass} disabled={zoom === ZOOMS.length - 1} onClick={() => go(zoom + 1)} aria-label="Zoom in">
            <span aria-hidden="true">+</span>
          </button>
          <button type="button" className={secondaryButtonClass} disabled={zoom === 0} onClick={() => go(0)}>
            Whole picture
          </button>
          {zoom > 0 && <span className="text-sm text-slate-600">Scroll or drag to look around.</span>}
        </div>
        <div className="relative">
          <div ref={view} onScroll={look} className="max-h-[70vh] overflow-auto bg-white" data-testid="picture-view">
            <button
              ref={box}
              type="button"
              disabled={disabled}
              aria-label={`${picture.alt.trim() || "Picture"}. Click your answer, or use the arrow keys to move the pin.`}
              onClick={(e) => {
                // Enter or Space: no place was pointed at.
                if (e.detail === 0) return;
                const p = at(e);
                if (p) put(p);
              }}
              onKeyDown={(e) => {
                const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
                if (!by) return;
                e.preventDefault();
                const step = e.shiftKey ? 5 : 1;
                const last = pins[pins.length - 1];
                const next: Point = last ? [clamp(last[0] + by[0] * step), clamp(last[1] + by[1] * step)] : [50, 50];
                onChange(last ? [...pins.slice(0, -1), next] : [next]);
              }}
              className={`relative mx-auto block ${disabled ? "" : "cursor-crosshair"}`}
              style={{ width: `${ZOOMS[zoom] * 100}%`, maxWidth: zoom === 0 ? Math.max(width, 320) : undefined, aspectRatio: `${width} / ${height}` }}
              data-testid="picture-target"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the question's picture */}
              <img src={picture.url} alt="" draggable={false} className="absolute inset-0 size-full" />
              {areas && <AreaShapes areas={areas} />}
              {areas?.map((a, i) => {
                const [x, y] = areaTop(a);
                return a.label ? (
                  <span key={i} className={`${tag} absolute -translate-x-1/2 border-accent-700 ${y > 8 ? "-translate-y-full" : ""}`} style={{ left: `${x}%`, top: `${y}%` }} data-testid="area-label">
                    {a.label}
                  </span>
                ) : null;
              })}
              {pins.map(([x, y], i) => (
                <span key={i} className="pointer-events-none absolute" style={{ left: `${x}%`, top: `${y}%` }} data-testid="picture-pin">
                  <svg viewBox="0 0 34 44" className="absolute -top-9 -left-3.5 h-9 w-7" aria-hidden="true">
                    <path d="M17 43C17 43 32 27 32 16A15 15 0 0 0 2 16C2 27 17 43 17 43Z" className={marks && !marks[i] ? "fill-red-700 stroke-white" : "fill-navy stroke-white"} strokeWidth="2" />
                    {most === 1 ? (
                      <circle cx="17" cy="16" r="5.5" className="fill-white" />
                    ) : (
                      <text x="17" y="22" textAnchor="middle" className="fill-white text-[17px] font-bold">
                        {i + 1}
                      </text>
                    )}
                  </svg>
                  {marks && <span className={`${tag} absolute -translate-x-1/2 border-navy ${y > 25 ? "-top-15" : "top-1"}`}>{own ? "Your" : "Their"} click</span>}
                </span>
              ))}
            </button>
          </div>
          {zoom > 0 && (
            <div className="pointer-events-none absolute top-2 left-2 w-28 rounded border-[1.5px] border-box bg-white p-0.5 sm:hidden" aria-hidden="true">
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- the same picture, small */}
                <img src={picture.url} alt="" className="w-full" />
                <span className="absolute border-2 border-accent-600" style={{ left: `${seen.x}%`, top: `${seen.y}%`, width: `${seen.w}%`, height: `${seen.h}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
      {hint && (
        <p className="mt-2 text-sm text-slate-600" role="status">
          {hint}
        </p>
      )}
      {!disabled && most > 1 && pins.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {pins.map((_, i) => (
            <button key={i} type="button" className={secondaryButtonClass} onClick={() => onChange(pins.filter((_x, j) => j !== i))}>
              Take off pin {i + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
