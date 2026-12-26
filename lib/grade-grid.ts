import { entryFor, lookText, cellLook, canEnter, undoOf, withEntry, type Entry, type Pick } from "@/lib/grade-entry";
import type { EntryResult, EntryRow } from "@/lib/grade-entry-actions";
import type { GradeCell, ShownAs } from "@/lib/grades";
import type { LatePolicy } from "@/lib/late-policy";

// The gradebook's cells, outside React (docs/gradebook-typing-design.md): which
// one is selected or being typed in, what's been entered and not come back from
// the server yet, and saving it, one save at a time. A cell listens to only
// itself, so typing in a class of 63 redraws one cell, not the table.

export type GridRow = { key: string; studentId: string; name: string; isTest: boolean; hrefs: (string | null)[]; cells: (GradeCell | null)[]; /** Per column: the assignment they weren't given. */ notGiven?: (string | null)[] };
export type GridColumn = { id: string; title: string; kind: GradeCell["kind"]; lesson?: true; as: ShownAs["as"]; worth: number };
export type GridData = { courseId: string; rows: GridRow[]; columns: GridColumn[]; policy: LatePolicy | null; /** The closed semester's name. */ closed: string | null; /** The whole class is closed: look, no typing. */ locked?: boolean };

export type At = { row: string; column: string };
export type Editing = { text: string; /** Starts with all of it selected. */ all: boolean; touched: boolean; problem: string | null };
export type SaveWord = "idle" | "saving" | "saved" | "error";

type Change = { id: number; key: string; entry: Entry };
type Said = { key: string; back: Entry };
export type Tools = {
  save: (rows: EntryRow[]) => Promise<EntryResult>;
  /** Ask the server for the page again. */
  refresh: () => void;
  say: (message: string, undo?: () => void) => void;
  ask: (message: string) => Promise<boolean>;
};

const MAX_ROWS = 500;

export class GradeGrid {
  private listeners = new Set<() => void>();
  private changes: Change[] = [];
  private queue = new Map<string, Entry>();
  private overlay = new Map<string, { base: GradeCell; cell: GradeCell }>();
  private last = 0;
  /** Changes up to here are saved, and up to there are in what the server sends next. */
  private saved = 0;
  private asked = 0;
  private refreshing = false;
  private again = false;
  private busy = false;
  private undos: Said[][] = [];
  private rowAt = new Map<string, number>();
  private columnAt = new Map<string, number>();
  private tools: Tools | null = null;

  at: At | null = null;
  editing: Editing | null = null;
  open = false;
  status: SaveWord = "idle";

  constructor(public data: GridData) {
    this.index();
  }

  connect(tools: Tools) {
    this.tools = tools;
  }
  subscribe = (listen: () => void) => {
    this.listeners.add(listen);
    return () => void this.listeners.delete(listen);
  };
  private tell() {
    for (const l of [...this.listeners]) l();
  }
  private index() {
    this.rowAt = new Map(this.data.rows.map((r, i) => [r.key, i]));
    this.columnAt = new Map(this.data.columns.map((c, i) => [c.id, i]));
  }

  /** What the server sent: everything saved before it was asked for is in it. */
  setData(data: GridData) {
    if (data === this.data) return;
    this.data = data;
    this.index();
    this.changes = this.changes.filter((c) => c.id > this.asked);
    this.overlay.clear();
    if (this.at && (!this.rowAt.has(this.at.row) || !this.columnAt.has(this.at.column))) {
      this.at = null;
      this.editing = null;
      this.open = false;
    }
    this.tell();
  }

  // -- Reading -----------------------------------------------------------------

  row = (key: string) => this.data.rows[this.rowAt.get(key) ?? -1];
  column = (id: string) => this.data.columns[this.columnAt.get(id) ?? -1];
  place(at: At) {
    return { r: this.rowAt.get(at.row) ?? -1, c: this.columnAt.get(at.column) ?? -1 };
  }
  /** The cell with what's been entered since; the same object until that changes. */
  cell(row: string, column: string): GradeCell | null {
    const r = this.row(row);
    const base = r?.cells[this.columnAt.get(column) ?? -1] ?? null;
    if (!base || this.changes.length === 0) return base;
    const key = `${r.studentId}:${column}`;
    const mine = this.changes.filter((c) => c.key === key);
    if (mine.length === 0) return base;
    const was = this.overlay.get(`${row}:${key}`);
    if (was?.base === base) return was.cell;
    const cell = mine.reduce((c, x) => withEntry(c, x.entry), base);
    this.overlay.set(`${row}:${key}`, { base, cell });
    return cell;
  }
  /** The assignment this student wasn't given; null when they were, or it isn't in their period. */
  notGiven(row: string, column: string): string | null {
    return this.row(row)?.notGiven?.[this.columnAt.get(column) ?? -1] ?? null;
  }
  /** The page again, after a change that wasn't typed in a cell. */
  reload() {
    this.tools?.refresh();
  }
  show(column: GridColumn, cell: GradeCell | null): ShownAs {
    return { as: column.as, worth: cell?.points?.possible ?? column.worth };
  }
  canEdit(at: At): boolean {
    return !this.data.locked && !this.row(at.row)?.isTest && canEnter(this.cell(at.row, at.column));
  }
  isAt = (row: string, column: string) => this.at?.row === row && this.at.column === column;
  get canUndo() {
    return this.undos.length > 0;
  }

  // -- Moving and typing ----------------------------------------------------------

  select(at: At, open = this.open) {
    if (this.isAt(at.row, at.column) && open === this.open && !this.editing) return;
    this.at = at;
    this.open = open;
    this.editing = null;
    this.tell();
  }
  /** One step, within the table; null at its edge. */
  next(dr: number, dc: number): At | null {
    if (!this.at) return null;
    const { r, c } = this.place(this.at);
    const row = this.data.rows[r + dr];
    const column = this.data.columns[c + dc];
    return row && column ? { row: row.key, column: column.id } : null;
  }
  setOpen(open: boolean) {
    if (open === this.open) return;
    this.open = open;
    this.tell();
  }
  edit(editing: Editing | null) {
    this.editing = editing;
    this.tell();
  }

  /** Done typing: saves what it came to, or nothing. */
  finish(pick: Pick | null) {
    const { at } = this;
    this.editing = null;
    if (!pick || !at || !this.pick(at, pick)) this.tell();
  }

  // -- Entering ----------------------------------------------------------------

  /** What to save for it; null when it changes nothing or can't be changed. */
  entryAt(at: At, pick: Pick): Entry | null {
    const cell = this.cell(at.row, at.column);
    return cell && this.canEdit(at) ? entryFor(cell, pick, this.data.policy) : null;
  }
  pick(at: At, pick: Pick): boolean {
    const entry = this.entryAt(at, pick);
    return entry ? this.enter([{ at, entry }]) : false;
  }

  /** `message` replaces "Ana Ortiz, Density lab: 8 / 10". `note`: the note before, for Undo. */
  enter(list: { at: At; entry: Entry; note?: string | null }[], message?: string): boolean {
    const backs: Said[] = [];
    for (const { at, entry, note } of list) {
      const cell = this.cell(at.row, at.column);
      const row = this.row(at.row);
      if (!cell || !row) continue;
      const key = `${row.studentId}:${at.column}`;
      backs.push({ key, back: undoOf(cell, entry, note ?? null) });
      this.add(key, entry);
    }
    if (backs.length === 0) return false;
    this.undos.push(backs);
    if (this.undos.length > 100) this.undos.shift();
    this.tell();
    const { at } = list[0];
    const now = this.cell(at.row, at.column);
    this.tools?.say(message ?? `${this.row(at.row).name}, ${this.column(at.column).title}: ${lookText(cellLook(now, this.show(this.column(at.column), now)))}`, () => this.undo());
    void this.flush();
    return true;
  }

  undo(): boolean {
    const back = this.undos.pop();
    if (!back) return false;
    for (const b of back) this.add(b.key, b.back);
    this.tell();
    void this.flush();
    return true;
  }

  private add(key: string, entry: Entry) {
    this.changes.push({ id: ++this.last, key, entry });
    this.forget(key);
    // The latest of each is what's saved, in the order they were first touched.
    this.queue.set(key, { ...this.queue.get(key), ...entry });
  }
  private forget(key: string) {
    for (const k of [...this.overlay.keys()]) if (k.endsWith(key)) this.overlay.delete(k);
  }

  private setStatus(status: SaveWord) {
    if (status === this.status) return;
    this.status = status;
    this.tell();
  }

  /** Saves what's waiting, one save at a time, then asks for the page once nothing is. */
  private async flush() {
    if (this.busy || !this.tools) return;
    this.busy = true;
    this.setStatus("saving");
    let failed = false;
    while (this.queue.size > 0) {
      const batch = [...this.queue].slice(0, MAX_ROWS);
      for (const [key] of batch) this.queue.delete(key);
      if (!(await this.send(batch, this.last, false))) failed = true;
    }
    this.busy = false;
    this.saved = this.last;
    this.setStatus(failed ? "error" : "saved");
    this.refresh();
  }

  /** One at a time: an older answer must not come after a newer score and hide it. */
  private refresh() {
    if (this.refreshing) {
      this.again = true;
      return;
    }
    this.refreshing = true;
    this.asked = this.saved;
    this.tools?.refresh();
  }
  /** The page has come back (or couldn't: what was entered stays on screen). */
  refreshed() {
    if (!this.refreshing) return;
    this.refreshing = false;
    if (!this.again) return;
    this.again = false;
    this.refresh();
  }

  /** `upTo`: the last change that was waiting when this left. */
  private async send(batch: [string, Entry][], upTo: number, handIn: boolean): Promise<boolean> {
    const rows = batch.map(([key, entry]): EntryRow => {
      const [studentId, activityId] = key.split(":");
      return { studentId, activityId, entry: handIn && entry.excused ? { ...entry, hand_in: true } : entry };
    });
    let result: EntryResult;
    try {
      result = await this.tools!.save(rows);
    } catch {
      result = { error: "That didn't save. Check your connection, then enter it again." };
    }
    if (result.partway && !handIn) {
      const excusing = batch.filter(([, e]) => e.excused === true);
      const only = excusing.length === 1 ? this.names(excusing[0][0]) : null;
      const yes = await this.tools!.ask(
        only ? `${only.name} is partway through ${only.title}. Excusing it hands in what's done so far. Excuse it?` : "A student is partway through one of these. Excusing it hands in what's done so far. Excuse them?",
      );
      if (yes) return this.send(batch, upTo, true);
      this.drop(excusing.map(([key]) => key), upTo);
      const rest = batch.filter(([, e]) => e.excused !== true);
      return rest.length === 0 || this.send(rest, upTo, false);
    }
    if (!result.error && !result.partway) return true;
    this.drop(batch.map(([key]) => key), upTo);
    const first = this.names(batch[0][0]);
    const who = batch.length === 1 && first ? `${first.name}, ${first.title}` : `${batch.length} grades`;
    this.tools!.say(`Not saved: ${who}. ${result.error ?? "Reload the page, then try again."}`);
    return false;
  }

  /** What couldn't be saved leaves the cell as it was. */
  private drop(keys: string[], upTo: number) {
    const gone = new Set(keys);
    this.changes = this.changes.filter((c) => !gone.has(c.key) || c.id > upTo);
    this.undos = this.undos.map((u) => u.filter((b) => !gone.has(b.key))).filter((u) => u.length > 0);
    for (const key of keys) this.forget(key);
    this.tell();
  }
  private names(key: string) {
    const [studentId, activityId] = key.split(":");
    const row = this.data.rows.find((r) => r.studentId === studentId);
    const column = this.column(activityId);
    return row && column ? { name: row.name, title: column.title } : null;
  }
}
