"use client";

import { useRef, useState } from "react";
import type { CoverBox } from "@/app/ui/help/page-picture";
import { PopUp } from "@/app/ui/pop-up";

const inside = (v: number, most: number) => Math.min(most, Math.max(0, v));

/** "Cover part of the picture": dark boxes over names and grades, by dragging or by the keyboard. */
export function CoverPicture({ url, boxes: before, onUse, onClose }: { url: string; boxes: CoverBox[]; onUse: (boxes: CoverBox[]) => void; onClose: () => void }) {
  const [boxes, setBoxes] = useState(before);
  /** Where the box being drawn started. */
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);

  const at = (e: React.PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { x: inside(((e.clientX - r.left) / r.width) * 100, 100), y: inside(((e.clientY - r.top) / r.height) * 100, 100) };
  };
  const end = () => {
    if (!from) return;
    setFrom(null);
    // A press without a drag isn't a box.
    setBoxes((all) => all.filter((b) => b.w > 0.5 && b.h > 0.5));
  };
  const change = (i: number, next: CoverBox | null) => {
    setBoxes((all) => all.flatMap((b, j) => (j === i ? (next ? [next] : []) : [b])));
    if (!next) add.current?.focus();
  };

  return (
    <PopUp
      title="Cover part of the picture"
      size="wide"
      testId="cover-picture"
      onClose={onClose}
      strip={
        <>
          <button
            ref={add}
            type="button"
            className="btn btn-plain"
            onClick={() => {
              setBoxes((all) => [...all, { x: 40, y: 45, w: 20, h: 8 }]);
              // The new box is ready for the arrow keys.
              requestAnimationFrame(() => area.current?.querySelector<HTMLElement>("button:last-of-type")?.focus());
            }}
          >
            Add a box
          </button>
          <button type="button" className="btn btn-plain" disabled={boxes.length === 0} onClick={() => setBoxes((all) => all.slice(0, -1))}>
            Take off the last box
          </button>
          <button type="button" className="btn btn-main" onClick={() => onUse(boxes)}>
            Use this picture
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-900">Drag over anything you don’t want to send, like a name or a grade.</p>
      <div
        ref={area}
        className="relative cursor-crosshair touch-none overflow-hidden rounded-lg border border-itemline select-none"
        data-testid="cover-area"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = at(e);
          setFrom(p);
          setBoxes((all) => [...all, { ...p, w: 0, h: 0 }]);
        }}
        onPointerMove={(e) => {
          if (!from) return;
          const p = at(e);
          setBoxes((all) => [...all.slice(0, -1), { x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) }]);
        }}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- made in this browser */}
        <img src={url} alt="The picture that will be sent" className="pointer-events-none block w-full" draggable={false} />
        {boxes.map((b, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Box ${i + 1}. The arrow keys move it, Shift and the arrow keys make it bigger or smaller, Delete takes it off.`}
            data-testid="cover-box"
            className="pointer-events-none absolute rounded-sm bg-ink"
            style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }}
            onKeyDown={(e) => {
              if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                change(i, null);
                return;
              }
              const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0];
              if (!dx && !dy) return;
              e.preventDefault();
              change(
                i,
                e.shiftKey
                  ? { ...b, w: Math.max(2, inside(b.w + dx, 100 - b.x)), h: Math.max(2, inside(b.h + dy, 100 - b.y)) }
                  : { ...b, x: inside(b.x + dx, 100 - b.w), y: inside(b.y + dy, 100 - b.h) },
              );
            }}
          />
        ))}
      </div>
    </PopUp>
  );
}
