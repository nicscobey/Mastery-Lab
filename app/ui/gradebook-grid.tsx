"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { GradePanel } from "@/app/ui/grade-panel";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { cellLook, editText, lookText, percentHint, readTyped, statusFor, STATUS_WORDS, type CellStatusWord } from "@/lib/grade-entry";
import { enterGrades } from "@/lib/grade-entry-actions";
import { GradeGrid, type At, type GridData } from "@/lib/grade-grid";
import { termName } from "@/lib/semesters";

// Typing in the gradebook (docs/gradebook-typing-design.md): click a cell and
// type a score or a status, move with the keyboard, and see the rest of a
// grade in the panel beside the table. lib/grade-grid.ts keeps the state.

const Grid = createContext<GradeGrid | null>(null);
export function useGrid() {
  const grid = useContext(Grid);
  if (!grid) throw new Error("Grade cells sit inside <Gradebook>.");
  return grid;
}
/** Re-renders only when what `read` returns changes, so it must return the same thing for the same state. */
export function useGridState<T>(read: (grid: GradeGrid) => T): T {
  const grid = useGrid();
  return useSyncExternalStore(
    grid.subscribe,
    () => read(grid),
    () => read(grid),
  );
}

const cellId = (row: string, column: string) => `grade-${row}-${column}`;
const atOf = (el: EventTarget | null): At | null => {
  const td = el instanceof Element ? el.closest<HTMLElement>("td[data-grade]") : null;
  return td ? { row: td.dataset.row!, column: td.dataset.grade! } : null;
};
/** The keyboard goes to the selected cell. */
function focusCell(grid: GradeGrid, scroll = true) {
  const { at } = grid;
  const td = at && document.getElementById(cellId(at.row, at.column));
  if (!td) return;
  td.focus({ preventScroll: true });
  if (scroll) td.scrollIntoView({ block: "nearest", inline: "nearest" });
}
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function Gradebook({ data, children }: { data: GridData; children: React.ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [grid] = useState(() => new GradeGrid(data));
  const [keys, setKeys] = useState(false);
  /** The keyboard was last in the table: moving a row can drop it. */
  const inTable = useRef(false);
  const pressed = useRef<{ again: boolean } | null>(null);

  useEffect(() => {
    grid.connect({
      save: enterGrades,
      refresh: () => startTransition(() => router.refresh()),
      say: (message, undo) => toast({ message, undo }),
      ask: (message) => askConfirm({ message, action: "Excuse" }),
    });
  }, [grid, router, toast]);
  // Before paint, so a cell never shows an old score in between; and a row
  // that moved (the table is sorted by this item) keeps the keyboard.
  useLayoutEffect(() => {
    grid.setData(data);
    if (inTable.current && document.activeElement === document.body) focusCell(grid, false);
  }, [grid, data]);
  useEffect(() => {
    if (!pending) grid.refreshed();
  }, [grid, pending]);

  const go = (dr: number, dc: number) => {
    const to = grid.next(dr, dc);
    if (to) grid.select(to);
    else if (grid.editing) grid.edit(null);
    focusCell(grid);
    return to !== null;
  };
  const start = (text?: string) => {
    const { at } = grid;
    if (!at) return;
    if (!grid.canEdit(at)) return grid.setOpen(true);
    const cell = grid.cell(at.row, at.column)!;
    grid.edit({ text: text ?? editText(cell, grid.show(grid.column(at.column), cell)), all: text === undefined, touched: text !== undefined, problem: null });
  };
  /** Saves what's in the box; false when it can't be used, which the box then says. */
  const commit = (): boolean => {
    const { at, editing } = grid;
    if (!at || !editing) return true;
    if (editing.touched) {
      const typed = readTyped(editing.text, grid.show(grid.column(at.column), grid.cell(at.row, at.column)));
      if (typed.is === "error") {
        grid.edit({ ...editing, problem: typed.message });
        return false;
      }
      grid.finish(typed);
    } else grid.finish(null);
    return true;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = atOf(e.target);
    if (!at) return;
    const { key } = e;
    if (grid.editing) {
      if (key === "Escape") {
        grid.edit(null);
        focusCell(grid, false);
      } else if (key === "Enter" || key === "Tab" || key === "ArrowDown" || key === "ArrowUp") {
        if (e.nativeEvent.isComposing) return;
        if (commit()) {
          if (key === "Tab") go(0, e.shiftKey ? -1 : 1);
          else go(key === "ArrowUp" || (key === "Enter" && e.shiftKey) ? -1 : 1, 0);
        }
      } else return;
      return e.preventDefault();
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
    if (step) go(step[0], step[1]);
    else if (key === "Tab") {
      // Past the last column, Tab goes on to the rest of the page.
      if (!grid.next(0, e.shiftKey ? -1 : 1)) return;
      go(0, e.shiftKey ? -1 : 1);
    } else if (key === "Enter" || key === "F2") start();
    else if (key === " ") grid.setOpen(!grid.open);
    else if (key === "Delete" || key === "Backspace") grid.pick(at, { is: "own" });
    else if (key === "Escape" && grid.open) grid.setOpen(false);
    else if (key.length === 1 && /[\p{L}\p{N}.]/u.test(key) && grid.canEdit(at)) start(key);
    else return;
    e.preventDefault();
  };

  const paste = (e: React.ClipboardEvent) => {
    const at = atOf(e.target);
    if (!at || grid.editing) return;
    e.preventDefault();
    const lines = e.clipboardData.getData("text").replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t"));
    const from = grid.place(at);
    const list: Parameters<GradeGrid["enter"]>[0] = [];
    let count = 0;
    let skipped = 0;
    for (const [i, line] of lines.entries()) {
      for (const [j, text] of line.entries()) {
        if (text.trim() === "") continue;
        const row = grid.data.rows[from.r + i];
        const column = grid.data.columns[from.c + j];
        const to = row && column ? { row: row.key, column: column.id } : null;
        if (!to || !grid.canEdit(to)) {
          skipped += 1;
          continue;
        }
        const typed = readTyped(text, grid.show(column, grid.cell(to.row, to.column)));
        if (typed.is === "error") return toast({ message: `Nothing pasted. Line ${i + 1}, "${text.trim().slice(0, 20)}": ${typed.message}` });
        if (typed.is === "own") continue;
        count += 1;
        const entry = grid.entryAt(to, typed);
        if (entry) list.push({ at: to, entry });
      }
    }
    if (list.length > 500) return toast({ message: "Nothing pasted. Paste up to 500 grades at a time." });
    const left = skipped > 0 ? ` ${skipped} didn't fit or can't be changed here.` : "";
    const said = `Pasted ${count} ${count === 1 ? "grade" : "grades"}.${left}`;
    if (list.length === 0 || !grid.enter(list, said)) toast({ message: count > 0 ? `Those grades are already there.${left}` : `Nothing to paste.${left}` });
  };

  // Undo from anywhere on the page, except in a box with its own.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || typing(e.target) || document.querySelector("dialog[open]") || !grid.canUndo) return;
      e.preventDefault();
      grid.undo();
      toast({ message: "Undone." });
    };
    const leaving = (e: BeforeUnloadEvent) => {
      if (grid.status === "saving") e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", leaving);
    };
  }, [grid, toast]);

  return (
    <Grid.Provider value={grid}>
      <div>
        {!data.locked && <Bar onKeys={() => setKeys(true)} />}
        <Selected />
        <div className="grade-work">
          <div
            className="min-w-0 flex-1"
            onMouseDown={(e) => {
              const at = atOf(e.target);
              if (!at || typing(e.target) || e.button !== 0) return;
              pressed.current = { again: grid.isAt(at.row, at.column) && atOf(document.activeElement) !== null };
            }}
            onBlur={(e) => {
              // A moved row drops it with nowhere next; a click elsewhere names where, or moves the pointer.
              if (e.relatedTarget) inTable.current = false;
            }}
            onFocus={(e) => {
              const at = atOf(e.target);
              inTable.current = at !== null;
              if (at && !grid.isAt(at.row, at.column)) grid.select(at);
            }}
            onClick={(e) => {
              const at = atOf(e.target);
              if (!at || typing(e.target)) return;
              const again = pressed.current?.again;
              pressed.current = null;
              if (!grid.isAt(at.row, at.column)) grid.select(at);
              if ((e.target as Element).closest("[data-details]")) grid.setOpen(!grid.open);
              // A finger opens the details, where the buttons are big; a mouse types in place.
              else if ((e.nativeEvent as PointerEvent).pointerType === "touch") grid.setOpen(true);
              // Nothing to type in work they weren't given: the details say so, and give it to them.
              else if (grid.notGiven(at.row, at.column)) grid.setOpen(true);
              else if (again) start();
            }}
            onKeyDown={onKeyDown}
            onPaste={paste}
            onCopy={(e) => {
              const at = atOf(e.target);
              const cell = at && grid.cell(at.row, at.column);
              if (!cell || grid.editing) return;
              e.preventDefault();
              e.clipboardData.setData("text/plain", editText(cell, grid.show(grid.column(at.column), cell)));
            }}
          >
            {children}
          </div>
          <Panel onClose={() => focusCell(grid, false)} />
        </div>
        <Choices
          onPick={(status) => {
            grid.finish({ is: "status", status });
            focusCell(grid, false);
          }}
        />
        {keys && <Shortcuts onClose={() => setKeys(false)} />}
      </div>
    </Grid.Provider>
  );
}

function Bar({ onKeys }: { onKeys: () => void }) {
  const grid = useGrid();
  const toast = useToast();
  const status = useGridState((g) => g.status);
  const canUndo = useGridState((g) => g.canUndo);
  return (
    <div className="grade-bar">
      <p className="text-sm text-slate-600">
        <span className="[@media(hover:none)]:hidden">
          Click a cell and type a score, or <kbd>EX</kbd> excused, <kbd>MI</kbd> missing, <kbd>LA</kbd> late.
        </span>
        <span className="hidden [@media(hover:none)]:inline">Tap a cell to enter a score or a status.</span>
      </p>
      <span className="ml-auto text-sm text-slate-600" data-testid="grades-saved" role="status">
        {{ idle: "", saving: "Saving…", saved: "✓ Saved", error: "Not saved" }[status]}
      </span>
      <button
        type="button"
        disabled={!canUndo}
        className={smallSecondaryButtonClass}
        onClick={() => {
          if (grid.undo()) toast({ message: "Undone." });
        }}
      >
        Undo
      </button>
      <button type="button" className={`${smallSecondaryButtonClass} [@media(hover:none)]:hidden`} onClick={onKeys}>
        Keyboard shortcuts
      </button>
    </div>
  );
}

/** Tints the student's name and the item's heading, so it's plain whose cell it is. */
function Selected() {
  const row = useGridState((g) => g.at?.row ?? null);
  const column = useGridState((g) => g.at?.column ?? null);
  if (!row || !column) return null;
  return <style>{`.grades-table tr[data-row="${CSS.escape(row)}"] > .grades-name, .grades-table thead th[data-column="${CSS.escape(column)}"] { background: #e2e4e7; }`}</style>;
}

function Panel({ onClose }: { onClose: () => void }) {
  const grid = useGrid();
  const open = useGridState((g) => g.open && g.at !== null);
  const row = useGridState((g) => g.at?.row ?? "");
  const column = useGridState((g) => g.at?.column ?? "");
  if (!open) return null;
  return (
    <GradePanel
      key={`${row}:${column}`}
      at={{ row, column }}
      onClose={() => {
        grid.setOpen(false);
        onClose();
      }}
    />
  );
}

const CODE: Record<CellStatusWord, string> = { excused: "EX", missing: "MI", late: "LA" };

/** Under the cell being typed in: what it takes, what's wrong with it, and the statuses. */
function Choices({ onPick }: { onPick: (status: CellStatusWord) => void }) {
  const grid = useGrid();
  const editing = useGridState((g) => g.editing);
  const box = useRef<HTMLDivElement>(null);
  const at = editing ? grid.at : null;
  useLayoutEffect(() => {
    const el = box.current;
    const td = at && document.getElementById(cellId(at.row, at.column));
    if (!el || !td) return;
    const place = () => {
      const b = td.getBoundingClientRect();
      const height = el.offsetHeight;
      el.style.left = `${Math.max(8, Math.min(b.left, window.innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${b.bottom + height + 8 > window.innerHeight ? b.top - height - 6 : b.bottom + 6}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });
  if (!editing || !at) return null;
  const show = grid.show(grid.column(at.column), grid.cell(at.row, at.column));
  const meant = /^\s*[a-z]/i.test(editing.text) ? statusFor(editing.text) : null;
  return (
    <div ref={box} className="grade-choices" data-testid="grade-choices" onMouseDown={(e) => e.preventDefault()}>
      <p id="grade-help" role={editing.problem ? "alert" : undefined} className={editing.problem ? "font-semibold text-red-800" : "text-slate-600"}>
        {editing.problem ?? (show.as === "points" && show.worth > 0 ? `Points out of ${Number(show.worth.toFixed(2))}, or a percent like 80%` : percentHint(editing.text, show.worth))}
      </p>
      {(["excused", "missing", "late"] as const).map((s) => (
        <button key={s} type="button" tabIndex={-1} data-meant={meant === s || undefined} onClick={() => onPick(s)}>
          {STATUS_WORDS[s]}
          <kbd>{CODE[s]}</kbd>
        </button>
      ))}
    </div>
  );
}

const SHORTCUTS: [string[], string][] = [
  [["0–9"], "Type a score, such as 8/10 or 80%. A number alone is in what Grades shows: points, or percents"],
  [["EX", "MI", "LA"], "Excused, Missing, Late"],
  [["Enter"], "Change the score; again to save and go down"],
  [["Tab"], "Save and go right"],
  [["↑", "↓", "←", "→"], "Move around"],
  [["Space"], "Open or close the details"],
  [["Delete"], "Go back to the student’s own score"],
  [["Esc"], "Cancel what you’re typing"],
  [["⌘ or Ctrl", "V"], "Paste a column of scores from a spreadsheet"],
  [["⌘ or Ctrl", "Z"], "Undo"],
];
function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <PopUp title="Keyboard shortcuts" size="question" onClose={onClose}>
      <dl className="grade-keys">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={what}>
            <dt>
              {keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </PopUp>
  );
}

/** One student's grade on one item. */
export function GradeBox({ row, column }: { row: string; column: string }) {
  const grid = useGrid();
  const cell = useGridState((g) => g.cell(row, column));
  const mode = useGridState((g) => (!g.isAt(row, column) ? (g.at === null && g.data.rows[0]?.key === row && g.data.columns[0]?.id === column ? "first" : "") : g.editing ? "typing" : "here"));
  const open = useGridState((g) => mode !== "" && g.isAt(row, column) && g.open);
  const notGiven = useGridState((g) => g.notGiven(row, column)) !== null;
  const col = grid.column(column);
  const who = grid.row(row);
  if (!col || !who) return <td />;
  const show = grid.show(col, cell);
  const look = cellLook(cell, show);
  const notes = [
    ...look.notes,
    ...(!cell || cell.status === "excused"
      ? []
      : [
          cell.unshared ? "Not shared yet" : "",
          cell.toGrade && (cell.status === "graded" || cell.status === "late") ? "New version to grade" : "",
          cell.otherSemester ? `Counts in ${termName(cell.otherSemester)}` : "",
          cell.dropped ? "Dropped" : "",
        ].filter(Boolean)),
  ];
  const label = cell ? lookText(look) : notGiven ? "Not given" : "not assigned, or not in the period then";
  return (
    <td
      role="gridcell"
      id={cellId(row, column)}
      data-grade={column}
      data-row={row}
      data-testid="grades-cell"
      data-status={look.status ?? undefined}
      data-not-given={notGiven || undefined}
      tabIndex={mode ? 0 : -1}
      aria-selected={mode === "here" || mode === "typing"}
      aria-label={`${who.name}, ${col.title}: ${[label, ...notes].join(", ")}${look.entered ? ", entered by you" : ""}`}
      title={cell || notGiven ? undefined : "Not assigned, or not in the period then"}
      className="grade-cell"
    >
      {mode === "typing" ? (
        <Typing label={`${who.name}, ${col.title}`} />
      ) : (
        <>
          <span className="grade-line" data-testid="grades-cell-text">
            <span className={look.pct !== null || look.status ? "font-semibold" : "text-slate-600"}>{notGiven ? "Not given" : look.main}</span>
            {look.word && <span className="grade-word">{look.word}</span>}
          </span>
          {/* The space keeps a line's words apart from the one above, as in the cell's label. */}
          {notes.length > 0 && " "}
          {notes.map((n) => (
            <span key={n} className={`block text-xs ${n === "New version to grade" ? "font-semibold text-brand-700" : "font-normal text-slate-600"}`}>
              {n}
            </span>
          ))}
          {look.entered && <i className="grade-mark" title="Typed in" />}
          {mode === "here" && (cell || notGiven) && (
            <button type="button" tabIndex={-1} data-details="" aria-label="Details" aria-expanded={open} title="Details (Space)" className="grade-details">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true" className="size-4">
                <path d="M4 5h16v14H4zM14 5v14" />
              </svg>
            </button>
          )}
        </>
      )}
    </td>
  );
}

function Typing({ label }: { label: string }) {
  const grid = useGrid();
  const toast = useToast();
  const editing = useGridState((g) => g.editing);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (grid.editing?.all) el.select();
    el.closest("td")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [grid]);
  if (!editing) return null;
  return (
    <input
      ref={box}
      className="grade-input"
      autoComplete="off"
      spellCheck={false}
      aria-label={`${label}: score, or EX, MI or LA`}
      aria-describedby="grade-help"
      aria-invalid={editing.problem !== null}
      value={editing.text}
      onChange={(e) => grid.edit({ text: e.target.value, all: false, touched: true, problem: null })}
      onBlur={() => {
        // Clicking away saves it, as moving on with the keyboard does.
        const { at, editing: now } = grid;
        if (!at || !now) return;
        const typed = now.touched ? readTyped(now.text, grid.show(grid.column(at.column), grid.cell(at.row, at.column))) : null;
        grid.finish(typed === null || typed.is === "error" ? null : typed);
        if (typed?.is === "error") toast({ message: `Not saved. ${typed.message}` });
      }}
    />
  );
}
