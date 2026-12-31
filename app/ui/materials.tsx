"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { EmptyClass } from "@/app/ui/class-start";
import { BoardProblem } from "@/app/ui/board-problem";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { MaterialIcon } from "@/app/ui/material-icon";
import { MenuLine } from "@/app/ui/menu";
import { AddPanel, LibraryButton, NewThingMenu, type Adding, type NewSetup } from "@/app/ui/new-thing";
import { PopUp } from "@/app/ui/pop-up";
import { ShowPanel } from "@/app/ui/show-panel";
import { useToast } from "@/app/ui/toast";
import { SubmitWord } from "@/app/ui/submit-by";
import { MoveTo } from "@/app/ui/unit-choice";
import { EditLinkItem } from "@/app/ui/unit-links";
import { HeadingTitle, NoteText } from "@/app/ui/unit-notes";
import { matchScore, pieceOf, type FindRow, type InsideHit } from "@/lib/find";
import {
  FIRST_VIEW,
  KIND_GROUPS,
  KIND_NAMES,
  SHOWS,
  SORTS,
  SUBMITS,
  filterMaterials,
  groupMaterials,
  readView,
  startsDown,
  viewWords,
  writeView,
  type Material,
  type MaterialState,
  type MaterialView,
  type Sort,
  type Submits,
} from "@/lib/materials";
import { archiveMaterials, markNotFinished, setSubmitBy } from "@/lib/materials-actions";
import { SUBMIT_CHOICES, SUBMIT_LABELS, SUBMIT_WORDS, type SubmitChoice } from "@/lib/submit-by";
import { removedNotes } from "@/lib/notes";
import { removeUnitNote } from "@/lib/unit-note-actions";
import { hideItems, showItems, type ShowInput } from "@/lib/visibility-actions";

// The Materials tab (docs/materials-design.md): everything in the class, one
// row each, sorted and filtered the teacher's way. The rules are in
// lib/materials.ts; the view lives in the address, so a link, a reload and
// the browser's Back all keep it.

/** Rows shown before "Show more". */
const PAGE = 100;

/** What the server adds when it's asked: the class's questions, and words found inside things. */
type Asked = { questions: Material[]; hits: Map<string, InsideHit>; failed: boolean };

/** Questions are only asked for when they're wanted: there can be thousands. */
function useAsked(courseId: string, q: string, wantQuestions: boolean, rows: Material[]): Asked | null {
  const [answer, setAnswer] = useState<(Asked & { key: string }) | null>(null);
  const key = JSON.stringify([q, wantQuestions]);
  const wanted = q !== "" || wantQuestions;
  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController();
    const ask = async <T,>(query: Record<string, string>): Promise<T> => {
      const r = await fetch(`/api/find?${new URLSearchParams({ class: courseId, ...query })}`, { signal: stop.signal });
      if (!r.ok) throw new Error(String(r.status));
      return (await r.json()) as T;
    };
    Promise.all([ask<{ questions: Material[] }>({ questions: "1" }), q ? ask<{ hits: InsideHit[]; questions: FindRow[] }>({ q }) : null])
      .then(([all, inside]) => setAnswer({ key, questions: all.questions, hits: new Map((inside?.hits ?? []).map((h) => [h.id, h])), failed: false }))
      .catch(() => {
        if (!stop.signal.aborted) setAnswer({ key, questions: [], hits: new Map(), failed: true });
      });
    return () => stop.abort();
    // Again when the rows change: something was changed or added.
  }, [courseId, key, q, wanted, rows]);
  if (!wanted) return { questions: [], hits: new Map(), failed: false };
  // The answer to what was asked before isn't this one's; a newer one for the same words is on its way.
  return answer?.key === key ? answer : null;
}

export function Materials({ rows, setup, closed = false }: { rows: Material[]; setup: NewSetup; /** Its school year is closed: everything opens and nothing changes. */ closed?: boolean }) {
  const { courseId, units } = setup;
  const params = useSearchParams();
  const toast = useToast();
  const view = readView((name) => params.get(name), units.map((u) => u.id));
  const [limit, setLimit] = useState(PAGE);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [showing, setShowing] = useState<string[] | null>(null);
  const [moving, setMoving] = useState<Material[] | null>(null);
  const [editing, setEditing] = useState<Material | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const asked = useAsked(courseId, view.q, view.kind === "questions", rows);
  const all = asked && asked.questions.length > 0 ? [...rows, ...asked.questions] : rows;
  const found = filterMaterials(all, view, (m) => matchScore(m, view.q) > 0 || asked?.hits.has(m.id) === true);
  const groups = groupMaterials(found, view, units);
  const byId = new Map(all.map((m) => [m.id, m]));
  const order = groups.flatMap((g) => g.rows.map((m) => m.id));
  const chosen = selected.map((id) => byId.get(id)).filter((m): m is Material => m !== undefined);

  const change = (next: Partial<MaterialView>) => {
    // From the address itself: two quick choices can come before the page has drawn the first.
    const address = new URLSearchParams(window.location.search);
    const now = readView((name) => address.get(name), units.map((u) => u.id));
    const query = writeView({ ...now, ...(next.sort && next.down === undefined ? { down: startsDown(next.sort) } : {}), ...next });
    setLimit(PAGE);
    setSelected([]);
    setShowing(null);
    // null, not history.state: Next then takes the new address into its router (as on Units).
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  };
  const startOver = () => change({ ...FIRST_VIEW, sort: view.sort, down: view.down });

  // --- Changes ---------------------------------------------------------------

  const count = (n: number) => (n === 1 ? "1 thing" : `${n} things`);
  const nameOf = (list: Material[]) => (list.length === 1 ? `“${list[0].title}”` : count(list.length));
  const done = () => {
    setSelected([]);
    setShowing(null);
  };
  const show = (list: Material[], input: ShowInput) =>
    startTransition(async () => {
      const r = await showItems(courseId, list.map((m) => m.id), input);
      setError(r.error ?? null);
      if (r.message) toast({ message: r.message });
      if (r.ok) done();
    });
  const allNow = (flagged: boolean): ShowInput => ({ periodIds: flagged ? [] : setup.periods.map((p) => p.id), opensAt: null, dueAt: null });
  /** Straight away when there's nothing to choose, otherwise with its panel. */
  const askShow = (list: Material[]) => {
    const hidden = list.filter((m) => m.showing && m.showing.visibility.hidden && m.state !== "archived");
    if (hidden.length === 0) return setError(list.some((m) => m.showing) ? "Students already see what you selected, or its unit is hidden: show the unit on Units." : "Skills, questions, rubrics and class news don’t have “Show to students”.");
    setError(null);
    if (hidden.every((m) => m.showing!.immediate && m.showing!.blocked.length === 0)) return show(hidden, allNow(hidden.every((m) => m.showing!.flagged)));
    setShowing(hidden.map((m) => m.id));
  };
  const hide = (list: Material[]) =>
    startTransition(async () => {
      const seen = list.filter((m) => m.showing && !m.showing.visibility.hidden && m.state !== "archived");
      if (seen.length === 0) return setError("Students don’t see any of these.");
      const ids = seen.map((m) => m.id);
      let r = await hideItems(courseId, ids, false);
      if (r.confirm) {
        if (!(await askConfirm({ message: r.confirm, action: "Hide" }))) return;
        r = await hideItems(courseId, ids, true);
      }
      setError(r.error ?? null);
      if (!r.ok) return;
      done();
      toast({
        message: r.message ?? "Hidden from students",
        // Each goes back to the periods that saw it, with their old dates.
        undo: async () => {
          for (const m of seen) {
            const back = await showItems(courseId, [m.id], { periodIds: m.showing!.shownTo, opensAt: null, dueAt: null });
            if (back.error) return { error: back.error };
          }
        },
      });
    });
  const slim = (list: Material[]) => list.map(({ id, refId, kind, title }) => ({ id, refId, kind, title }));
  const archive = async (list: Material[], archived: boolean) => {
    const can = list.filter((m) => m.canArchive && (m.state === "archived") !== archived);
    const cant = list.length - can.length;
    if (can.length === 0) return setError(archived ? "Resources, links, files and class news can’t be archived. Hide them, or remove them on their own page." : "These aren’t archived.");
    const students = archived && can.some((m) => m.showing && !m.showing.visibility.hidden);
    if (
      archived &&
      (students || can.length > 1) &&
      !(await askConfirm({ message: `Archive ${nameOf(can)}?${students ? " Students stop seeing it; their work and scores are kept." : ""} You can bring ${can.length === 1 ? "it" : "them"} back: choose Archived under Show.`, action: "Archive", danger: false }))
    ) {
      return;
    }
    startTransition(async () => {
      const r = await archiveMaterials(courseId, slim(can), archived);
      setError(r.error ?? null);
      if (r.error) return;
      done();
      toast({
        message: `${nameOf(can)} ${archived ? "archived" : can.length === 1 ? "is back" : "are back"}.${cant > 0 ? ` ${count(cant)} can’t be.` : ""}`,
        undo: archived && !students ? () => archiveMaterials(courseId, slim(can), false) : undefined,
      });
    });
  };
  /** How hand-ins are submitted, for all of the ticked ones. */
  const submitted = (value: SubmitChoice) => {
    const list = chosen.filter((m) => m.kind === "handin" && m.state !== "archived");
    if (list.length === 0) return setError("You choose this for hand-ins. Everything else in STEMwise is submitted online by itself.");
    const before = Map.groupBy(list, (m) => m.submitBy as SubmitChoice);
    startTransition(async () => {
      const r = await setSubmitBy(courseId, list.map((m) => m.refId), value);
      setError(r.error ?? null);
      if (r.error) return;
      done();
      const others = chosen.length - list.length;
      toast({
        message: `${nameOf(list)}: ${SUBMIT_WORDS[value].toLowerCase()}.${others > 0 ? ` Only hand-ins changed.` : ""}`,
        undo: async () => {
          for (const [was, some] of before) {
            const back = await setSubmitBy(courseId, some.map((m) => m.refId), was);
            if (back.error) return { error: back.error };
          }
        },
      });
    });
  };
  const mark = (m: Material, notFinished: boolean) =>
    startTransition(async () => {
      const r = await markNotFinished(courseId, m.id, notFinished);
      setError(r.error ?? null);
    });
  const remove = async (m: Material) => {
    const what = m.kind === "text" ? "this text" : m.kind === "notes" ? `the notes “${m.title}”` : `the ${KIND_NAMES[m.kind].toLowerCase()} “${m.title}”`;
    if (!(await askConfirm({ message: `Remove ${what}? Students won't see it any more.${m.kind === "file" ? " The file stays in your storage until you remove it there." : m.kind === "notes" ? removedNotes(m.made) : ""}`, action: "Remove" }))) return;
    startTransition(async () => {
      const r = await removeUnitNote(courseId, m.refId);
      setError(r.error ?? null);
    });
  };

  const menuOf = (m: Material): MenuEntry[] => {
    if (closed) return m.href === null ? [] : [{ label: "Open", href: m.href, outside: m.outside }];
    const s = m.showing;
    const open = m.state !== "archived";
    const note = m.kind === "heading" || m.kind === "text" || m.kind === "link" || m.kind === "file" || m.kind === "notes";
    // Notes are changed on their own page.
    const hasPage = m.kind === "notes";
    const entries: (MenuEntry | false)[] = [
      m.href !== null && { label: "Open", href: m.href, outside: m.outside },
      note && !hasPage && { label: { heading: "Change the heading", text: "Change the text", link: "Edit link", file: "Rename file" }[m.kind as "heading" | "text" | "link" | "file"], go: () => setEditing(m) },
      open && s !== null && s.visibility.hidden && { label: "Show to students…", go: () => askShow([m]) },
      open && s !== null && !s.visibility.hidden && { label: "Hide from students", go: () => hide([m]) },
      m.takesUnit && m.kind !== "question" && { label: m.unitId === null ? "Put in a unit…" : "Move to another unit…", go: () => setMoving([m]) },
      s !== null && open && !s.flagged && m.state === "hidden" && s.visibility.hidden && { label: "Mark as not finished", go: () => mark(m, true) },
      m.marked && { label: "Mark as finished", go: () => mark(m, false) },
      m.canArchive && (open ? { label: "Archive", go: () => void archive([m], true) } : { label: "Bring back", go: () => void archive([m], false) }),
      note && { label: "Remove", go: () => void remove(m), danger: true },
    ];
    return entries.filter((x) => x !== false);
  };

  // --- What's on the page -------------------------------------------------------

  const live = (id: MaterialView["show"]) => rows.filter((m) => (id === "all" ? m.state !== "archived" : m.state === id)).length;
  const kinds = KIND_GROUPS.filter((g) => g.id === "questions" || g.id !== "text" || view.kind === "text" || rows.some((m) => m.kind === "heading" || m.kind === "text"));
  const select = (label: string, value: string, onChange: (v: string) => void, options: { id: string; label: string }[], className = "") => (
    <label className={`flex items-center gap-2 text-sm font-semibold text-slate-900 max-sm:w-full ${className}`}>
      <span className="shrink-0 max-sm:w-16">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="box-input min-w-0 px-2 font-normal max-sm:flex-1 sm:max-w-64">
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const waiting = asked === null;
  const showPanel = showing && (
    <ShowFor list={showing.map((id) => byId.get(id)).filter((m): m is Material => m !== undefined)} setup={setup} busy={pending} onShow={show} onCancel={() => setShowing(null)} />
  );
  let left = limit;

  if (rows.length === 0 && closed) return <p className="empty-state px-5 py-6 text-sm">This class has nothing in it.</p>;
  if (rows.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end gap-2">
          <LibraryButton setup={setup} />
          <NewThingMenu setup={setup} onAdd={setAdding} />
        </div>
        {adding && <AddPanel setup={setup} adding={adding} itemsIn={() => []} onDone={() => setAdding(null)} />}
        <p className="text-sm">Everything you make for this class is listed here, whether or not it&rsquo;s in a unit or students can see it.</p>
        {!adding && <EmptyClass courseId={courseId} tab="materials" canCopy={setup.canCopy} onNewUnit={() => setAdding({ what: "unit", unitId: null })} />}
      </div>
    );
  }

  return (
    <div className="space-y-3" aria-busy={pending}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-3 max-sm:basis-full">
          {select("Sort by", view.sort, (v) => change({ sort: v as Sort }), [...SORTS])}
          {select("Show", view.show, (v) => change({ show: v as MaterialView["show"] }), SHOWS.map((s) => ({ id: s.id, label: `${s.label} (${live(s.id)})` })))}
          {select("Unit", view.unit, (v) => change({ unit: v }), [
            { id: "any", label: "Any or none" },
            { id: "in", label: "In a unit" },
            { id: "none", label: "Not in a unit" },
            ...units.map((u) => ({ id: u.id, label: u.title })),
          ])}
          {select("Submitted", view.submit, (v) => change({ submit: v as Submits }), SUBMITS.map((x) => ({ id: x.id, label: x.label })))}
          {select("Kind", view.kind, (v) => change({ kind: v as MaterialView["kind"] }), [{ id: "all", label: "Every kind" }, ...kinds.map((k) => ({ id: k.id, label: k.label }))], "sm:hidden sideways:flex")}
          {!closed && <button
            type="button"
            aria-pressed={selecting}
            onClick={() => {
              setSelecting(!selecting);
              setSelected([]);
              setShowing(null);
            }}
            className={`${secondaryButtonClass} max-sm:hidden`}
          >
            {selecting ? "Done" : "Select"}
          </button>}
        </div>
        {!closed && (
          <div className="flex flex-wrap gap-2 max-sm:ml-auto">
            <LibraryButton setup={setup} />
            <NewThingMenu setup={setup} onAdd={setAdding} />
          </div>
        )}
      </div>

      <div role="group" aria-label="Kind" className="flex flex-wrap gap-1.5 max-sm:hidden sideways:hidden">
        {[{ id: "all" as const, label: "Every kind" }, ...kinds].map((k) => (
          <button key={k.id} type="button" aria-pressed={view.kind === k.id} onClick={() => change({ kind: k.id })} className="chip">
            {k.label}
          </button>
        ))}
      </div>

      {adding && <AddPanel setup={setup} adding={adding} itemsIn={(unitId) => rows.filter((m) => m.unitId === unitId && m.showing !== null).map((m) => ({ title: m.title }))} onDone={() => setAdding(null)} />}

      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
        {view.q && (
          <button type="button" onClick={() => change({ q: "" })} aria-label={`Stop showing only results for “${view.q}”`} className={smallSecondaryButtonClass}>
            Results for “{view.q}” <span aria-hidden>✕</span>
          </button>
        )}
        <p role="status" className="text-sm text-slate-600" data-testid="materials-count">
          {pending ? "Saving…" : waiting ? "Looking…" : viewWords(found.length, view, units)}
        </p>
      </div>
      {asked?.failed && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          Couldn&rsquo;t look inside questions and instructions. Check your connection and reload the page.
        </p>
      )}
      {error && <BoardProblem onClose={() => setError(null)}>{error}</BoardProblem>}

      {found.length === 0 && !waiting && (
        <div className="panel px-5 py-6 text-sm" data-testid="nothing-matches">
          <p className="text-base font-semibold text-navy">Nothing matches that</p>
          <p className="mt-1 text-slate-700">
            {view.q ? "Try fewer words, or show everything and look down the list." : "Nothing in this class fits all of what you chose above."}
          </p>
          <button type="button" onClick={startOver} className={`${secondaryButtonClass} mt-4`}>
            Show everything
          </button>
        </div>
      )}

      {found.length > 0 && (
        // Not a scrolling box: it would cut off the last rows' menus.
        <div className="table-box !overflow-visible">
          <table className="site-table w-full table-fixed border-collapse text-sm" aria-label="Materials" data-testid="materials">
            <thead>
              <tr>
                <Heading id="name" view={view} onSort={change} className="rounded-tl-[7px]">
                  Name
                </Heading>
                <Heading id="unit" view={view} onSort={change} className="w-[17%] max-sm:hidden">
                  Unit
                </Heading>
                <Heading id="seen" view={view} onSort={change} className="w-[17%] max-sm:hidden">
                  Students see it
                </Heading>
                <Heading id="submitted" view={view} onSort={change} className="w-[12%] max-sm:hidden">
                  Submitted
                </Heading>
                <Heading id="due" view={view} onSort={change} className="w-[12%] max-sm:hidden">
                  Due
                </Heading>
                <Heading id="changed" view={view} onSort={change} className="w-[12%] max-sm:hidden">
                  Last changed
                </Heading>
                <th scope="col" className="w-14 rounded-tr-[7px]">
                  <span className="sr-only">More</span>
                </th>
              </tr>
            </thead>
            {groups.map((g) => {
              const shown = g.rows.slice(0, Math.max(0, left));
              left -= g.rows.length;
              if (shown.length === 0) return null;
              return (
                <tbody key={g.id}>
                  {g.title !== null && (
                    <tr className="row-more">
                      <th scope="rowgroup" colSpan={7} className="border-t border-itemline bg-weekgray px-3 py-1.5 text-navy">
                        <span className="flex justify-between gap-3 font-bold">
                          <span className="min-w-0 [overflow-wrap:anywhere]">{g.title}</span>
                          <span>
                            {g.rows.length}
                            <span className="sr-only"> {g.rows.length === 1 ? "thing" : "things"}</span>
                          </span>
                        </span>
                      </th>
                    </tr>
                  )}
                  {shown.map((m) => (
                    <Row
                      key={`${m.kind}-${m.id}`}
                      m={m}
                      unit={!m.takesUnit ? null : (units.find((u) => u.id === m.unitId)?.title ?? "No unit")}
                      q={view.q}
                      hit={asked?.hits.get(m.id)}
                      menu={menuOf(m)}
                      selecting={selecting}
                      ticked={selected.includes(m.id)}
                      onTick={(shift) => {
                        const last = selected.at(-1);
                        if (!shift || !last || !order.includes(last)) return setSelected((x) => (x.includes(m.id) ? x.filter((y) => y !== m.id) : [...x, m.id]));
                        const [from, to] = [order.indexOf(last), order.indexOf(m.id)].sort((a, b) => a - b);
                        setSelected((x) => [...new Set([...x.filter((y) => y !== m.id), ...order.slice(from, to + 1).filter((y) => y !== m.id), m.id])]);
                      }}
                      panel={!selecting && showing?.[0] === m.id ? showPanel : null}
                    />
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
      {found.length > limit && (
        <button type="button" onClick={() => setLimit(limit + PAGE)} className={secondaryButtonClass}>
          Show {Math.min(PAGE, found.length - limit)} more
        </button>
      )}

      {selecting && (
        <div role="region" aria-label="Selected things" className="sticky bottom-3 z-20 overflow-hidden rounded-lg border border-navy bg-white text-sm shadow-lg">
          {showPanel}
          {chosen.some((m) => m.kind === "handin") && (
            <div role="group" aria-labelledby="submit-them" className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5" data-testid="submit-them">
              <span id="submit-them" className="mr-auto font-semibold text-slate-900">
                Students submit {chosen.filter((m) => m.kind === "handin").length === 1 ? "it" : "them"}
              </span>
              {SUBMIT_CHOICES.map((v) => (
                <button key={v} type="button" disabled={pending} onClick={() => submitted(v)} className={smallSecondaryButtonClass}>
                  {SUBMIT_LABELS[v]}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="mr-auto font-semibold text-navy" aria-live="polite">
              {chosen.length === 0 ? "Tick rows to select them (Shift-click for a range)" : `${chosen.length} selected`}
            </span>
            <button type="button" disabled={chosen.length === 0 || pending} onClick={() => setSelected([])} className={smallSecondaryButtonClass}>
              Clear
            </button>
            <button type="button" disabled={chosen.length === 0 || pending} onClick={() => hide(chosen)} className={smallSecondaryButtonClass}>
              Hide
            </button>
            <button
              type="button"
              disabled={chosen.length === 0 || pending}
              onClick={() => {
                const list = chosen.filter((m) => m.takesUnit && m.kind !== "question");
                if (list.length === 0) return setError("Rubrics and class news don’t go in units, and a question goes where its skill is.");
                setError(null);
                setMoving(list);
              }}
              className={smallSecondaryButtonClass}
            >
              Move to…
            </button>
            {chosen.length > 0 && chosen.every((m) => m.state === "archived") ? (
              <button type="button" disabled={pending} onClick={() => void archive(chosen, false)} className={smallPrimaryButtonClass}>
                Bring back
              </button>
            ) : (
              <>
                <button type="button" disabled={chosen.length === 0 || pending} onClick={() => void archive(chosen, true)} className={smallSecondaryButtonClass}>
                  Archive
                </button>
                <button type="button" disabled={chosen.length === 0 || pending} onClick={() => askShow(chosen)} className={smallPrimaryButtonClass}>
                  Show to students…
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {moving && (
        <MoveTo
          courseId={courseId}
          items={moving}
          units={units}
          from={moving.every((m) => m.unitId === moving[0].unitId) ? moving[0].unitId : undefined}
          onClose={() => setMoving(null)}
          onMoved={() => setSelected([])}
        />
      )}
      {editing && <EditNote courseId={courseId} m={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Heading({ id, view, onSort, className = "", children }: { id: Sort; view: MaterialView; onSort: (v: Partial<MaterialView>) => void; className?: string; children: React.ReactNode }) {
  const mine = view.sort === id;
  return (
    <th scope="col" aria-sort={mine ? (view.down ? "descending" : "ascending") : "none"} className={`px-3 py-1 ${className}`}>
      <button type="button" onClick={() => onSort(mine ? { down: !view.down } : { sort: id })} className="inline-flex min-h-8 items-center gap-1 text-left font-semibold hover:underline">
        {children}
        <span aria-hidden className="w-3">
          {mine ? (view.down ? "↓" : "↑") : ""}
        </span>
      </button>
    </th>
  );
}

const DOT: Record<MaterialState, string> = {
  shown: "rounded-full bg-accent-700",
  scheduled: "rounded-full border-2 border-accent-700 bg-linear-to-r from-accent-700 from-50% to-white to-50%",
  hidden: "rounded-full border-2 border-slate-600 bg-white",
  unfinished: "rotate-45 rounded-[2px] bg-amber-800",
  used: "rounded-full bg-slate-300",
  archived: "rounded-full bg-slate-300",
};

/** "Yes", "From Mon, Jan 11", "Not finished"; `full`: it stands without the column's heading ("Students see it"). */
function SeenWords({ m, full = false }: { m: Material; full?: boolean }) {
  const words =
    m.state === "scheduled" ? (
      <>
        {full ? "Students see it from" : "From"} <LocalTime value={m.from!} weekday />
      </>
    ) : !full ? (
      m.words
    ) : m.state === "shown" ? (
      m.words === "Yes" ? (
        "Students see it"
      ) : (
        `${m.words.replace(/^Only /, "")} sees it`
      )
    ) : m.state === "hidden" ? (
      "Hidden from students"
    ) : (
      m.words
    );
  return (
    <span className="flex items-start gap-2">
      <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 ${DOT[m.state]}`} />
      <span className="min-w-0">
        <span className={m.state === "unfinished" ? "font-semibold text-amber-800" : "text-slate-800"}>{words}</span>
        {m.note && <span className="block text-slate-600">{m.note}</span>}
      </span>
    </span>
  );
}

function DueWords({ due, full = false }: { due: NonNullable<Material["due"]>; full?: boolean }) {
  const before = due.closes ? (due.past ? "Closed " : "Closes ") : full ? (due.past ? "Was due " : "Due ") : "";
  return (
    <>
      {before}
      <LocalTime value={due.at} weekday />
      {due.varies && <span className={full ? "" : "block text-xs text-slate-600"}>{full ? " · dates vary" : "dates vary"}</span>}
    </>
  );
}

/** "Today", "Yesterday", then the date. */
function Changed({ at }: { at: string }) {
  const inBrowser = useInBrowser();
  if (!inBrowser) return <LocalTime value={at} monthDay />;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const date = new Date(at);
  const ago = Math.round((day(new Date()) - day(date)) / 86_400_000);
  if (ago <= 0) return "Today";
  if (ago === 1) return "Yesterday";
  return date.getFullYear() === new Date().getFullYear() ? <LocalTime value={at} monthDay /> : <LocalTime value={at} dateOnly />;
}

type MenuEntry = { label: string; danger?: boolean } & ({ href: string; outside?: boolean } | { go: () => void });

function Row({
  m,
  unit,
  q,
  hit,
  menu,
  selecting,
  ticked,
  onTick,
  panel,
}: {
  m: Material;
  /** Null: it never goes in one. */
  unit: string | null;
  q: string;
  /** Where the words were found, when the server found them. */
  hit: InsideHit | undefined;
  menu: MenuEntry[];
  selecting: boolean;
  ticked: boolean;
  onTick: (shift: boolean) => void;
  panel: React.ReactNode;
}) {
  // Its name already shows why it's here; otherwise the words inside do.
  const piece = q && !m.title.toLowerCase().includes(q.toLowerCase()) ? (hit ? { where: hit.where, part: pieceOf(hit.text, q) } : m.inside ? { where: "In it:", part: pieceOf(m.inside, q) } : null) : null;
  const nameClass = "font-semibold text-slate-900 [overflow-wrap:anywhere]";
  return (
    <>
      <tr data-testid="material" data-kind={m.kind} data-state={m.state} className={ticked ? "outline-2 -outline-offset-2 outline-navy" : ""}>
        <th scope="row" className="px-3 py-2 align-top font-normal">
          <span className="flex items-start gap-3">
            {selecting && <input type="checkbox" checked={ticked} onChange={() => {}} onClick={(e) => onTick(e.shiftKey)} aria-label={`Select ${m.title}`} className="mt-0.5 size-4 shrink-0 max-sm:hidden" />}
            <span className="text-navy">
              <MaterialIcon kind={m.kind} />
            </span>
            <span className="min-w-0">
              {m.href === null ? (
                <span className={nameClass}>{m.title}</span>
              ) : m.outside ? (
                <a href={m.href} target="_blank" rel="noopener noreferrer" className={`${nameClass} hover:text-brand-700`}>
                  {m.title}
                  <span aria-hidden className="ml-1 font-normal">
                    ↗
                  </span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                <Link href={m.href} prefetch={false} className={`${nameClass} hover:text-brand-700`}>
                  {m.title}
                </Link>
              )}
              <span className="block text-slate-600">
                {KIND_NAMES[m.kind]}
                {unit !== null && <span className="sm:hidden"> · {unit}</span>}
              </span>
              {piece?.part && (
                <span className="mt-0.5 block text-slate-700" data-testid="found-inside">
                  {piece.where} “{piece.part.before}
                  <mark className="rounded-[2px] bg-gold/50 text-inherit">{piece.part.hit}</mark>
                  {piece.part.after}”
                </span>
              )}
              <span className="mt-0.5 block sm:hidden">
                <SeenWords m={m} full />
                <SubmitWord by={m.submitBy} whole className="block text-slate-900" />
                {m.due && (
                  <span className="block text-slate-600">
                    <DueWords due={m.due} full />
                  </span>
                )}
              </span>
            </span>
          </span>
        </th>
        <td className="px-3 py-2 align-top text-slate-700 max-sm:hidden">{unit ?? <span aria-label="Doesn’t go in a unit">–</span>}</td>
        <td className="px-3 py-2 align-top max-sm:hidden">
          <SeenWords m={m} />
        </td>
        <td className="px-3 py-2 align-top text-slate-900 max-sm:hidden">
          <SubmitWord by={m.submitBy} heading="Submitted" />
        </td>
        <td className="px-3 py-2 align-top max-sm:hidden">{m.due && <DueWords due={m.due} />}</td>
        <td className="px-3 py-2 align-top text-slate-700 max-sm:hidden">
          <Changed at={m.changedAt} />
        </td>
        <td className="py-1 pr-2 text-right align-top">
          {menu.length > 0 && <RowMenu title={m.title} entries={menu} />}
        </td>
      </tr>
      {panel && (
        <tr className="row-more">
          <td colSpan={7} className="!p-0">
            {panel}
          </td>
        </tr>
      )}
    </>
  );
}

function RowMenu({ title, entries }: { title: string; entries: MenuEntry[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Made only while it's open: there's one for every row.
  const [open, setOpen] = useState(false);
  return (
    <details ref={ref} onToggle={(e) => setOpen(e.currentTarget.open)} className="relative inline-block">
      <summary aria-label={`More for ${title}`} className="icon-button cursor-pointer list-none text-lg font-bold [&::-webkit-details-marker]:hidden">
        ⋯
      </summary>
      <div role="menu" className="menu menu-sheet paper absolute right-0 z-40 mt-1 w-64 text-left">
        {open &&
          entries.map((x) => (
            <span key={x.label} role="none" className="contents">
              {x.danger && <MenuLine />}
              {"href" in x ? (
                <Link href={x.href} role="menuitem" className="menu-item" {...(x.outside && { target: "_blank", rel: "noopener noreferrer" })}>
                  {x.label}
                </Link>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    ref.current?.removeAttribute("open");
                    x.go();
                  }}
                  className={`menu-item ${x.danger ? "menu-remove" : ""}`}
                >
                  {x.label}
                </button>
              )}
            </span>
          ))}
      </div>
    </details>
  );
}

/** Who sees it, from when, and Due: the same panel as on Units. */
function ShowFor({ list, setup, busy, onShow, onCancel }: { list: Material[]; setup: NewSetup; busy: boolean; onShow: (list: Material[], input: ShowInput) => void; onCancel: () => void }) {
  if (list.length === 0) return null;
  const one = list.length === 1 ? list[0] : null;
  const ready = list.filter((m) => m.showing!.blocked.length === 0);
  const blocked = list.flatMap((m) => m.showing!.blocked.map((b) => ({ ...b, text: one ? b.text : `${m.title}: ${b.text}` })));
  return (
    <ShowPanel
      key={list.map((m) => m.id).join()}
      title={one ? `Show ${one.title}` : `Show ${list.length} things`}
      periods={setup.periods}
      blocked={ready.length === 0 ? blocked : []}
      skipped={ready.length > 0 ? blocked : []}
      practice={list.some((m) => m.kind === "practice")}
      canvasDue={one?.showing?.canvasDue}
      busy={busy}
      onCancel={onCancel}
      onShow={(input) => onShow(ready, input)}
    />
  );
}

/** A heading, text, link or file has no page of its own: it's changed here. */
function EditNote({ courseId, m, onClose }: { courseId: string; m: Material; onClose: () => void }) {
  return (
    <PopUp title={{ heading: "Heading", text: "Text", link: "Link", file: "File" }[m.kind as "heading" | "text" | "link" | "file"]} onClose={onClose}>
      {m.kind === "heading" ? (
        <div className="space-y-4">
          <HeadingTitle courseId={courseId} noteId={m.refId} title={m.title} />
          <button type="button" onClick={onClose} className={primaryButtonClass}>
            Done
          </button>
        </div>
      ) : m.kind === "text" ? (
        <NoteText courseId={courseId} noteId={m.refId} html={m.html ?? ""} editing onDone={onClose} />
      ) : (
        <EditLinkItem courseId={courseId} noteId={m.refId} kind={m.kind as "link" | "file"} title={m.title} url={m.kind === "link" ? m.href : null} onDone={onClose} />
      )}
    </PopUp>
  );
}
