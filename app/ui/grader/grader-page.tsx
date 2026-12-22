"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { COLOR_HEX, rectFrom, tidyStroke, type Mark, type MarkColor, type Tool } from "@/lib/grader";
import { drawPage, readyFirstPage } from "@/lib/grader-pdf";

// One page in the grader: the PDF page (or the photo, while the PDF is being
// made) with the teacher's marks over it, drawn as fractions of the page.
// The page can be turned for viewing; the PDF and the marks don't change.

type Point = { x: number; y: number };

export type PageProps = {
  number: number;
  docKey: string;
  doc: PDFDocumentProxy | null;
  /** A photo instead of a PDF page (the PDF isn't made yet). */
  imageUrl: string | null;
  /** The page's width in CSS pixels (the column's width times the zoom). */
  width: number;
  rotation: 0 | 90 | 180 | 270;
  marks: Mark[];
  tool: Tool;
  color: MarkColor;
  selectedId: string | null;
  readOnly?: boolean;
  /** Draw it now, not when it scrolls near (page 1). */
  eager: boolean;
  onDrawn?: (number: number) => void;
  onCreate: (mark: Omit<Mark, "id" | "number">) => void;
  onSelect: (id: string | null) => void;
  onMove: (id: string, shape: Mark["shape"]) => void;
};

export function GraderPage(p: PageProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(p.eager);
  const [ratio, setRatio] = useState(11 / 8.5);
  const [drawnAt, setDrawnAt] = useState<number | null>(null);
  const onDrawn = useRef(p.onDrawn);
  useEffect(() => {
    onDrawn.current = p.onDrawn;
  });

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: "800px 0px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [near]);

  // Draw the PDF page; page 1 comes from the copy drawn ahead of time when there is one.
  useEffect(() => {
    if (!p.doc || !near || !canvas.current || p.width <= 0) return;
    let cancelled = false;
    const target = canvas.current;
    const ready = p.number === 1 ? readyFirstPage(p.docKey, p.width) : null;
    const done = () => {
      if (cancelled) return;
      setDrawnAt(p.width);
      onDrawn.current?.(p.number);
    };
    if (ready) {
      void ready.then((pre) => {
        if (cancelled) return;
        target.width = pre.width;
        target.height = pre.height;
        target.getContext("2d")?.drawImage(pre, 0, 0);
        setRatio(pre.height / pre.width);
        done();
      });
    } else {
      void drawPage(p.doc, p.number, target, p.width).then(
        ({ ratio: r }) => {
          if (cancelled) return;
          setRatio(r);
          done();
        },
        () => {},
      );
    }
    return () => {
      cancelled = true;
    };
  }, [p.doc, p.docKey, p.number, p.width, near]);

  const drawn = drawnAt !== null || (p.imageUrl !== null && near);
  const turned = p.rotation === 90 || p.rotation === 270;
  // The page box keeps the page's own shape; the frame around it takes the turned shape.
  const pageW = turned ? p.width / ratio : p.width;
  const pageH = pageW * ratio;
  const frameH = turned ? pageW : pageH;

  return (
    <div
      ref={box}
      className="relative mx-auto"
      style={{ width: p.width, height: frameH }}
      data-testid="grader-page"
      data-page={p.number}
      data-drawn={drawn ? "true" : "false"}
    >
      <div
        className="absolute top-1/2 left-1/2 overflow-hidden rounded-sm bg-white shadow ring-1 ring-slate-200"
        style={{ width: pageW, height: pageH, transform: `translate(-50%, -50%) rotate(${p.rotation}deg)` }}
      >
        {!drawn && <div className="absolute inset-0 animate-pulse bg-slate-100" aria-hidden />}
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link to the student's own photo
          <img
            src={near ? p.imageUrl : undefined}
            alt={`Page ${p.number}`}
            className="block h-full w-full object-contain"
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth) setRatio(img.naturalHeight / img.naturalWidth);
              onDrawn.current?.(p.number);
            }}
            draggable={false}
          />
        ) : (
          <canvas ref={canvas} role="img" aria-label={`Page ${p.number}`} className="block h-full w-full" />
        )}
        <MarksLayer {...p} />
      </div>
    </div>
  );
}

/** The marks over a page, and the tools' clicks and drags. */
function MarksLayer(p: PageProps) {
  const layer = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ kind: "rect" | "draw"; start: Point; points: [number, number][]; end: Point } | null>(null);
  const [moving, setMoving] = useState<{ id: string; from: Point; by: Point } | null>(null);

  // A point on the page, undoing the view's turn.
  const at = (e: React.PointerEvent): Point => {
    const r = layer.current!.parentElement!.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = (e.clientY - r.top) / r.height;
    switch (p.rotation) {
      case 90:
        return { x: v, y: 1 - u };
      case 180:
        return { x: 1 - u, y: 1 - v };
      case 270:
        return { x: 1 - v, y: u };
      default:
        return { x: u, y: v };
    }
  };

  const down = (e: React.PointerEvent) => {
    if (p.readOnly || e.button !== 0) return;
    if (p.tool === "select") {
      p.onSelect(null);
      return;
    }
    const pt = at(e);
    if (p.tool === "highlight" || p.tool === "box") {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraft({ kind: "rect", start: pt, end: pt, points: [] });
    } else if (p.tool === "draw") {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraft({ kind: "draw", start: pt, end: pt, points: [[pt.x, pt.y]] });
    } else {
      // Comment, text, ✓, ✕: where it's clicked.
      p.onCreate({ page: p.number, kind: p.tool, color: p.color, shape: { x: round(pt.x), y: round(pt.y) }, body: "" });
    }
  };
  const move = (e: React.PointerEvent) => {
    if (moving) {
      const pt = at(e);
      setMoving({ ...moving, by: { x: pt.x - moving.from.x, y: pt.y - moving.from.y } });
      return;
    }
    if (!draft) return;
    const pt = at(e);
    setDraft(draft.kind === "draw" ? { ...draft, end: pt, points: [...draft.points, [pt.x, pt.y]] } : { ...draft, end: pt });
  };
  const up = () => {
    if (moving) {
      const m = p.marks.find((x) => x.id === moving.id);
      if (m && (Math.abs(moving.by.x) > 0.002 || Math.abs(moving.by.y) > 0.002)) p.onMove(m.id, shifted(m.shape, moving.by));
      setMoving(null);
      return;
    }
    if (!draft) return;
    if (draft.kind === "rect") {
      const r = rectFrom(draft.start, draft.end);
      if (r.w > 0.005 && r.h > 0.005) {
        p.onCreate({ page: p.number, kind: p.tool as "highlight" | "box", color: p.color, shape: roundRect(r), body: "" });
      }
    } else if (draft.points.length > 1) {
      p.onCreate({ page: p.number, kind: "draw", color: p.color, shape: { points: tidyStroke(draft.points), width: 0.004 }, body: "" });
    }
    setDraft(null);
  };

  const pickMark = (e: React.PointerEvent, m: Mark) => {
    if (p.readOnly || p.tool !== "select") return;
    e.stopPropagation();
    p.onSelect(m.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    setMoving({ id: m.id, from: at(e), by: { x: 0, y: 0 } });
  };

  const shown = p.marks.map((m) => (moving && moving.id === m.id ? { ...m, shape: shifted(m.shape, moving.by) } : m));
  const cursor = p.readOnly ? "default" : p.tool === "select" ? "default" : p.tool === "text" ? "text" : "crosshair";

  return (
    <div
      ref={layer}
      className="absolute inset-0 touch-none select-none"
      style={{ cursor }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        setDraft(null);
        setMoving(null);
      }}
      data-testid="marks-layer"
    >
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
        {shown.map((m) => {
          const c = COLOR_HEX[m.color];
          const sel = m.id === p.selectedId;
          if (m.kind === "highlight" && "w" in m.shape) {
            return <rect key={m.id} x={m.shape.x} y={m.shape.y} width={m.shape.w} height={m.shape.h} fill={c} fillOpacity={0.25} stroke={sel ? c : "none"} strokeWidth={2} vectorEffect="non-scaling-stroke" />;
          }
          if (m.kind === "box" && "w" in m.shape) {
            return <rect key={m.id} x={m.shape.x} y={m.shape.y} width={m.shape.w} height={m.shape.h} fill="none" stroke={c} strokeWidth={sel ? 4 : 2.5} vectorEffect="non-scaling-stroke" />;
          }
          if (m.kind === "draw" && "points" in m.shape) {
            return (
              <polyline
                key={m.id}
                points={m.shape.points.map(([x, y]) => `${x},${y}`).join(" ")}
                fill="none"
                stroke={c}
                strokeWidth={sel ? 4 : 2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            );
          }
          return null;
        })}
        {draft?.kind === "rect" &&
          (() => {
            const r = rectFrom(draft.start, draft.end);
            return p.tool === "highlight" ? (
              <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={COLOR_HEX[p.color]} fillOpacity={0.25} />
            ) : (
              <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={COLOR_HEX[p.color]} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
            );
          })()}
        {draft?.kind === "draw" && (
          <polyline
            points={draft.points.map(([x, y]) => `${x},${y}`).join(" ")}
            fill="none"
            stroke={COLOR_HEX[p.color]}
            strokeWidth={2.5}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {/* Rectangles and lines can be picked with Select too. */}
      {p.tool === "select" &&
        !p.readOnly &&
        shown
          .filter((m) => "w" in m.shape || "points" in m.shape)
          .map((m) => {
            const b = bounds(m.shape);
            return (
              <div
                key={`hit-${m.id}`}
                className="absolute"
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, cursor: "move" }}
                onPointerDown={(e) => pickMark(e, m)}
              />
            );
          })}
      {shown
        .filter((m) => m.kind === "comment" || m.kind === "text" || m.kind === "check" || m.kind === "cross")
        .map((m) => {
          if (!("x" in m.shape) || "w" in m.shape) return null;
          const c = COLOR_HEX[m.color];
          const sel = m.id === p.selectedId;
          const style = { left: `${m.shape.x * 100}%`, top: `${m.shape.y * 100}%`, cursor: !p.readOnly && p.tool === "select" ? "move" : undefined };
          if (m.kind === "comment") {
            return (
              <span
                key={m.id}
                className={`absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-bold text-white shadow ${sel ? "ring-4 ring-amber-300" : ""}`}
                style={{ ...style, backgroundColor: c }}
                onPointerDown={(e) => pickMark(e, m)}
                id={`pin-${m.id}`}
                data-testid="mark-pin"
                data-number={m.number ?? ""}
                aria-hidden
              >
                {m.number}
              </span>
            );
          }
          if (m.kind === "text") {
            return (
              <span
                key={m.id}
                className={`absolute max-w-[40%] -translate-y-1/2 rounded px-1 text-sm leading-snug font-semibold whitespace-pre-wrap ${sel ? "ring-2 ring-amber-300" : ""}`}
                style={{ ...style, color: c }}
                onPointerDown={(e) => pickMark(e, m)}
                data-testid="mark-text"
                aria-hidden
              >
                {m.body || "Text"}
              </span>
            );
          }
          return (
            <span
              key={m.id}
              className={`absolute -translate-x-1/2 -translate-y-1/2 text-3xl leading-none font-black ${sel ? "rounded ring-2 ring-amber-300" : ""}`}
              style={{ ...style, color: c }}
              onPointerDown={(e) => pickMark(e, m)}
              data-testid="mark-stamp"
              aria-hidden
            >
              {m.kind === "check" ? "✓" : "✕"}
            </span>
          );
        })}
    </div>
  );
}

const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
const roundRect = (r: { x: number; y: number; w: number; h: number }) => ({ x: round(r.x), y: round(r.y), w: round(r.w), h: round(r.h) });

function shifted(shape: Mark["shape"], by: Point): Mark["shape"] {
  if ("points" in shape) return { ...shape, points: tidyStroke(shape.points.map(([x, y]) => [x + by.x, y + by.y])) };
  if ("w" in shape) {
    return roundRect({ x: Math.min(1 - shape.w, Math.max(0, shape.x + by.x)), y: Math.min(1 - shape.h, Math.max(0, shape.y + by.y)), w: shape.w, h: shape.h });
  }
  return { x: round(shape.x + by.x), y: round(shape.y + by.y) };
}

function bounds(shape: Mark["shape"]) {
  if ("w" in shape) return shape;
  if ("points" in shape) {
    const xs = shape.points.map((q) => q[0]);
    const ys = shape.points.map((q) => q[1]);
    const pad = 0.01;
    const x = Math.max(0, Math.min(...xs) - pad);
    const y = Math.max(0, Math.min(...ys) - pad);
    return { x, y, w: Math.min(1, Math.max(...xs) + pad) - x, h: Math.min(1, Math.max(...ys) + pad) - y };
  }
  return { x: shape.x, y: shape.y, w: 0, h: 0 };
}
