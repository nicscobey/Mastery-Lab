"use client";

import { useId, useRef, useState } from "react";
import { PicturePins } from "@/app/ui/picture-pins";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import type { PictureMap } from "@/lib/question-pictures";
import type { ClickAsk, ClickSpec, MatchAsk, MatchSpec, OrderAsk, OrderSpec, PlacedAsk, PlacedGiven, PlacedMarks, PlacedType, Point, SortAsk, SortSpec } from "@/lib/placed-answers";

// Matching, put in order, sort into groups and click the picture, as a
// student answers them (docs/review/question-types.md, part 7), in practice,
// a quiz and a preview; with `marks`, as they're looked back at. Everything
// works with a tap or the keyboard; with a mouse it can be dragged too.

type Props<A> = {
  ask: A;
  given: PlacedGiven | null;
  onChange: (next: PlacedGiven | null) => void;
  disabled: boolean;
  /** Once it's marked: right and wrong, and the right answers. */
  marks: PlacedMarks | null;
};

export function PlacedAnswer({ type, ask, given, onChange = () => {}, disabled = false, marks = null, own = true, pictures }: {
  type: PlacedType;
  ask: PlacedAsk;
  given: PlacedGiven | null;
  onChange?: (next: PlacedGiven | null) => void;
  disabled?: boolean;
  marks?: PlacedMarks | null;
  /** The student's own answer; false on the teacher's page. */
  own?: boolean;
  /** The question's pictures: click the picture shows one of them. */
  pictures?: PictureMap;
}) {
  const shared = { given, onChange, disabled: disabled || marks !== null, marks };
  return (
    <div data-testid={`placed-${type}`} data-marked={marks ? (marks.correct ? "right" : "wrong") : undefined}>
      {type === "match" ? (
        <Match ask={ask as MatchAsk} {...shared} />
      ) : type === "order" ? (
        <Order ask={ask as OrderAsk} {...shared} />
      ) : type === "sort" ? (
        <Sort ask={ask as SortAsk} {...shared} />
      ) : (
        <PicturePins
          own={own}
          picture={pictures?.[(ask as ClickAsk).picture]}
          pins={given && "pins" in given ? given.pins : []}
          most={(ask as ClickAsk).pins}
          onChange={(pins: Point[]) => onChange(pins.length ? { pins } : null)}
          disabled={shared.disabled}
          marks={marks ? (marks.marks as boolean[]) : null}
          areas={marks ? (marks.key as ClickSpec).areas : null}
        />
      )}
    </div>
  );
}

const Grip = () => (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="hidden size-4 shrink-0 text-slate-500 [@media(pointer:fine)]:block" fill="currentColor">
    {[3.5, 8, 12.5].flatMap((y) => [5, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
  </svg>
);

const tileClass =
  "inline-flex min-h-11 items-center gap-2 rounded-lg border-[1.5px] border-box bg-white px-3 py-1.5 text-left font-semibold text-slate-900 select-none hover:bg-slate-50 disabled:hover:bg-white";
const RIGHT = "border-accent-500 bg-accent-50";
const WRONG = "border-red-400 bg-red-50";
const Mark = ({ ok }: { ok: boolean }) => (
  <span className={`shrink-0 text-sm font-bold ${ok ? "text-accent-700" : "text-red-700"}`}>
    <span aria-hidden="true">{ok ? "✓" : "✗"}</span>
    <span className="sr-only">{ok ? "Right" : "Wrong"}</span>
  </span>
);

/** A thing dragged with a mouse: its words, kept here because the browser hides them until it's dropped. */
function useDrag() {
  const held = useRef<string | null>(null);
  const [over, setOver] = useState<string | number | null>(null);
  return {
    over,
    from: (word: string, on = true) => ({
      draggable: on,
      onDragStart: (e: React.DragEvent) => {
        // Not copying: the page blocks and reports other drags.
        e.stopPropagation();
        held.current = word;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", word);
      },
      onDragEnd: () => {
        held.current = null;
        setOver(null);
      },
    }),
    to: (key: string | number, drop: (word: string) => void) => ({
      onDragOver: (e: React.DragEvent) => {
        if (held.current === null) return;
        e.preventDefault();
        if (over !== key) setOver(key);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        const word = held.current;
        held.current = null;
        setOver(null);
        if (word !== null) drop(word);
      },
    }),
  };
}

function Match({ ask, given, onChange, disabled, marks }: Props<MatchAsk>) {
  const put = given && "put" in given ? given.put : ask.items.map(() => null);
  const [at, setAt] = useState<number | null>(() => {
    const first = put.indexOf(null);
    return first < 0 ? null : first;
  });
  const id = useId();
  const drag = useDrag();
  const key = marks ? (marks.key as MatchSpec).answers : null;
  const ok = marks ? (marks.marks as boolean[]) : null;
  const now = disabled ? null : at;
  const left = put.filter((x) => x === null).length;

  /** The next box still empty, after this one. */
  const nextEmpty = (list: (string | null)[], from: number) => {
    for (let k = 1; k <= list.length; k += 1) if (list[(from + k) % list.length] === null) return (from + k) % list.length;
    return null;
  };
  const place = (i: number, word: string) => {
    // An answer that's used once moves from the box it was in.
    const next = put.map((x, j) => (j === i ? word : !ask.again && x === word ? null : x));
    onChange({ put: next });
    const go = nextEmpty(next, i);
    setAt(go);
    if (go !== null) document.getElementById(`${id}-${go}`)?.scrollIntoView({ block: "nearest" });
  };
  const open = (i: number) => {
    setAt(i);
    if (put[i] === null) return;
    const next = put.map((x, j) => (j === i ? null : x));
    onChange(next.some((x) => x !== null) ? { put: next } : null);
  };
  const tiles = ask.answers.filter((a) => ask.again || !put.includes(a));
  return (
    <div className="mt-3">
      {!marks && (
        <p className="mb-3 text-sm text-slate-600">
          Choose an answer for the highlighted box, and the next box is highlighted for you.
          <span className="hidden [@media(pointer:fine)]:inline"> You can also drag answers.</span>
          {ask.again && " An answer can be used more than once."}
        </p>
      )}
      <div className={marks ? "" : "gap-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(12rem,18rem)] md:items-start"}>
        <ol className="divide-y divide-slate-200 border-y border-slate-200">
          {ask.items.map((item, i) => {
            const word = put[i];
            const on = now === i;
            return (
              <li key={item} id={`${id}-${i}`} className="grid scroll-my-20 grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 py-2" data-testid="match-row">
                <span className="text-sm text-slate-500">{i + 1}</span>
                <span className="text-base break-words text-slate-900">{item}</span>
                <div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => open(i)}
                    {...(disabled ? {} : drag.to(i, (w) => place(i, w)))}
                    {...drag.from(word ?? "", !disabled && word !== null)}
                    aria-label={`${item}: ${word ?? "empty"}`}
                    aria-current={on || undefined}
                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left font-semibold break-words text-slate-900 ${
                      ok ? `border-2 ${ok[i] ? RIGHT : WRONG}` : on || drag.over === i ? "border-[3px] border-navy bg-gray" : word ? "border-[1.5px] border-box bg-white" : "border-[1.5px] border-dashed border-box bg-white"
                    }`}
                  >
                    <span className={word ? "min-w-0" : "font-normal text-slate-600"}>{word ?? (on ? "Choose an answer" : ok ? "No answer" : "")}</span>
                    {ok && <Mark ok={ok[i]} />}
                  </button>
                  {ok && key && !ok[i] && <p className="mt-1 text-sm font-semibold text-accent-800">{key[i]}</p>}
                </div>
              </li>
            );
          })}
        </ol>
        {!marks && (
          // On a phone the answers stay at the bottom, with the item they're for.
          <div className="sticky bottom-0 z-10 -mx-1 mt-3 max-h-[45vh] overflow-auto rounded-lg border border-slate-300 bg-gray p-3 md:static md:mx-0 md:mt-0 md:max-h-none" data-testid="match-answers">
            <p className="mb-2 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-navy" aria-live="polite">
                {now !== null ? ask.items[now] : "All matched"}
              </span>
              <span className="shrink-0 text-slate-600">{left ? `${left} left` : "Tap a box to change it"}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {tiles.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={tileClass}
                  // With every box filled, take one out first: which one is being answered must be clear.
                  disabled={disabled || now === null}
                  onClick={() => now !== null && place(now, a)}
                  {...drag.from(a, !disabled)}
                  data-testid="match-answer"
                >
                  <Grip />
                  <span className="min-w-0 break-words">{a}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Order({ ask, given, onChange, disabled, marks }: Props<OrderAsk>) {
  const items = given && "order" in given ? given.order : ask.items;
  const drag = useDrag();
  const ok = marks ? (marks.marks as boolean[]) : null;
  const [said, setSaid] = useState("");
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange({ order: next });
    setSaid(`${items[from]} is now ${to + 1} of ${items.length}`);
  };
  return (
    <div className="mt-3">
      {ask.top && <p className="mb-1.5 text-sm font-medium text-slate-600">{ask.top}</p>}
      <ol className="space-y-2">
        {items.map((item, i) => (
          <li
            key={item}
            {...drag.from(item, !disabled)}
            {...(disabled ? {} : drag.to(i, (w) => move(items.indexOf(w), i)))}
            className={`flex min-h-13 items-center gap-3 rounded-lg py-1.5 pr-1.5 pl-3 ${ok ? `border-2 ${given && ok[i] ? RIGHT : WRONG}` : drag.over === i ? "border-[3px] border-navy bg-gray" : "border-[1.5px] border-box bg-white"} ${disabled ? "" : "[@media(pointer:fine)]:cursor-grab"}`}
            data-testid="order-step"
          >
            {!disabled && <Grip />}
            <span className="w-5 shrink-0 font-bold text-navy">{i + 1}</span>
            <span className="min-w-0 flex-1 text-base break-words text-slate-900">{item}</span>
            {ok ? (
              <Mark ok={given !== null && ok[i]} />
            ) : (
              <span className="flex shrink-0">
                {([-1, 1] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-label={`Move ${item} ${d < 0 ? "up" : "down"}`}
                    disabled={disabled || i + d < 0 || i + d >= items.length}
                    onClick={() => move(i, i + d)}
                    className="flex size-11 items-center justify-center rounded-lg text-navy hover:bg-slate-100 disabled:opacity-30"
                  >
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d={d < 0 ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} />
                    </svg>
                  </button>
                ))}
              </span>
            )}
          </li>
        ))}
      </ol>
      {ask.bottom && <p className="mt-1.5 text-sm font-medium text-slate-600">{ask.bottom}</p>}
      {marks ? (
        !marks.correct && (
          <div className="mt-3" data-testid="right-order">
            <p className="text-sm font-semibold text-accent-800">The right order</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-6 text-base text-slate-900">
              {(marks.key as OrderSpec).items.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          </div>
        )
      ) : (
        <p className="mt-3 text-sm text-slate-600">
          <span className="hidden [@media(pointer:fine)]:inline">Drag, or use the arrows.</span>
          <span className="[@media(pointer:fine)]:hidden">Use the arrows to move a step.</span>
        </p>
      )}
      <p className="sr-only" role="status">
        {said}
      </p>
    </div>
  );
}

function Sort({ ask, given, onChange, disabled, marks }: Props<SortAsk>) {
  const mine = given && "in" in given ? given.in : {};
  const [held, setHeld] = useState<string | null>(null);
  const drag = useDrag();
  const ok = marks ? (marks.marks as Record<string, boolean>) : null;
  const key = marks ? (marks.key as SortSpec) : null;
  const loose = ask.items.filter((i) => mine[i] === undefined);
  const place = (item: string, group: number | null) => {
    const next = { ...mine };
    if (group === null) delete next[item];
    else next[item] = group;
    // Kept in the order they're shown, so the same answer always saves the same.
    const list = ask.items.flatMap((i) => (next[i] === undefined ? [] : [[i, next[i]] as const]));
    onChange(list.length ? { in: Object.fromEntries(list) } : null);
    setHeld(null);
  };
  const belongs = (item: string) => key?.groups.find((g) => g.items.includes(item))?.name ?? "No group";
  const tile = (item: string) => {
    const wrong = ok !== null && !ok[item];
    return (
      <li key={item}>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={ok ? undefined : held === item}
          onClick={(e) => {
            // Inside a group: this tap picks the item up, it isn't a tap on the group.
            e.stopPropagation();
            setHeld(held === item ? null : item);
          }}
          {...drag.from(item, !disabled)}
          className={`${tileClass} max-w-full ${ok ? (wrong ? WRONG : RIGHT) : held === item ? "outline-3 outline-navy" : ""}`}
          data-testid="sort-item"
        >
          {!disabled && <Grip />}
          <span className="min-w-0 break-words">{item}</span>
          {ok && <Mark ok={!wrong} />}
        </button>
        {wrong && <p className="mt-0.5 text-sm font-semibold text-accent-800">{belongs(item)}</p>}
      </li>
    );
  };
  return (
    <div className="mt-3 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {ask.groups.map((name, n) => (
          <div
            key={name}
            {...(disabled ? {} : drag.to(n, (w) => place(w, n)))}
            onClick={() => held !== null && place(held, n)}
            className={`min-h-28 rounded-lg p-3 ${drag.over === n ? "border-2 border-navy bg-gray" : held !== null ? "cursor-pointer border-2 border-dashed border-navy" : "border-2 border-slate-300"}`}
            data-testid="sort-group"
          >
            <div className="flex min-h-9 items-center justify-between gap-2">
              <h3 className="font-semibold text-navy">{name}</h3>
              {held !== null && (
                <button type="button" className={secondaryButtonClass} aria-label={`Put ${held} in ${name}`} onClick={(e) => { e.stopPropagation(); place(held, n); }}>
                  Put here
                </button>
              )}
            </div>
            <ul className="mt-2 flex flex-wrap gap-2">{ask.items.filter((i) => mine[i] === n).map(tile)}</ul>
          </div>
        ))}
      </div>
      {(loose.length > 0 || !marks) && (
        <div className="rounded-lg border border-slate-300 bg-gray p-3" {...(disabled ? {} : drag.to("loose", (w) => place(w, null)))} data-testid="sort-loose">
          {marks && <p className="mb-2 text-sm font-semibold text-slate-700">Not in a group</p>}
          {loose.length > 0 ? <ul className="flex flex-wrap gap-2">{loose.map(tile)}</ul> : <p className="text-sm text-slate-600">Every item is in a group.</p>}
          {held !== null && mine[held] !== undefined && (
            <button type="button" className={`${secondaryButtonClass} mt-2`} onClick={() => place(held, null)}>
              Take {held} out
            </button>
          )}
        </div>
      )}
      {!marks && (
        <p className="text-sm text-slate-600">
          Tap an item, then its group.<span className="hidden [@media(pointer:fine)]:inline"> You can also drag.</span>
          {ask.loose && " Some items may not fit any group: leave those out."}
        </p>
      )}
    </div>
  );
}
