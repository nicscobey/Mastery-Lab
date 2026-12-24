"use client";

import { useState } from "react";
import { MoveClasses } from "@/app/ui/admin/move-classes";
import { SearchIcon } from "@/app/ui/admin/people-list";
import { useListSearch } from "@/app/ui/admin/use-list-search";
import { secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { RelativeDay } from "@/app/ui/relative-day";
import { movedSays, needsTeacherSays, type AdminClass, type AdminTeacher } from "@/lib/admin-classes";
import { undoMove } from "@/lib/admin-classes-actions";
import { calledName, periodList, plural } from "@/lib/admin-people";

// Admin › Classes: every class this year and its teacher. Choosing classes
// stays while you search for more; what to do with them is in the bar below.

export const CLASS_PAGE = 50;

function addressOf(q: string, teacherId: string | null, show: number) {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (teacherId) p.set("teacher", teacherId);
  if (show > CLASS_PAGE) p.set("show", String(show));
  const s = p.toString();
  return s ? `/admin/classes?${s}` : "/admin/classes";
}

type Moved = { batch: string; classes: AdminClass[]; to: string };

export function ClassesList({ classes, total, filters, needTeacher, teachers, search, teacherId, show }: {
  classes: AdminClass[];
  total: number;
  /** The teachers who have a class, for the filter. */
  filters: { id: string; name: string }[];
  needTeacher: AdminClass[];
  /** Everyone a class can go to. */
  teachers: AdminTeacher[];
  search: string;
  teacherId: string | null;
  show: number;
}) {
  const { typed, type, filter, go, pending, ready } = useListSearch({ search, filter: teacherId, page: CLASS_PAGE, addressOf });
  const [chosen, setChosen] = useState<AdminClass[]>([]);
  const [moving, setMoving] = useState(false);
  const [moved, setMoved] = useState<Moved | null>(null);
  // As the page has them now, for one chosen a while ago.
  const latest = new Map([...needTeacher, ...classes].map((c) => [c.id, c]));
  const picked = chosen.map((c) => latest.get(c.id) ?? c);
  const choose = (c: AdminClass) => {
    setMoved(null);
    setChosen((was) => (was.some((x) => x.id === c.id) ? was.filter((x) => x.id !== c.id) : [...was, c]));
  };
  return (
    <div className="space-y-4">
      <form
        role="search"
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          go(typed, filter);
        }}
      >
        <div className="relative min-w-0 flex-1 basis-64">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
            <SearchIcon />
          </span>
          <input
            type="search"
            className="box-input block w-full py-2 pr-3 pl-9"
            aria-label="Find a class"
            placeholder="Class or teacher"
            maxLength={200}
            value={typed}
            disabled={!ready}
            onChange={(e) => type(e.target.value)}
          />
        </div>
        <select className="box-input min-w-0 px-2 max-sm:w-full" aria-label="Teacher" value={filter ?? ""} disabled={!ready} onChange={(e) => go(typed, e.target.value || null)}>
          <option value="">All teachers</option>
          {filters.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          {filter && !filters.some((t) => t.id === filter) && <option value={filter}>{teachers.find((t) => t.id === filter)?.name ?? "A teacher with no classes"}</option>}
        </select>
      </form>
      {moved && <MovedMessage key={moved.batch} moved={moved} onUndone={() => setMoved(null)} />}
      {needTeacher.length > 0 && (
        <Message kind="warn" testId="needs-teacher">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p>
              <strong>{needsTeacherSays(needTeacher)[0]}</strong> {needsTeacherSays(needTeacher)[1]}
            </p>
            <button
              type="button"
              className={smallSecondaryButtonClass}
              disabled={!ready}
              onClick={() => {
                setMoved(null);
                setChosen(needTeacher);
                setMoving(true);
              }}
            >
              Choose a teacher
            </button>
          </div>
        </Message>
      )}
      <p className="text-sm text-slate-600">Select a class to change its teacher. Teachers only see classes they&rsquo;ve been added to.</p>
      {total === 0 ? (
        <div className="panel px-4 py-6 text-sm" data-testid="no-class">
          <p className="text-base font-semibold text-navy">{search || teacherId ? "No class matches that" : "No classes yet this school year"}</p>
          {(search || teacherId) && (
            <button type="button" className={`${secondaryButtonClass} mt-4`} onClick={() => go("", null)}>
              Show all classes
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="sr-only" aria-live="polite" data-testid="classes-count">
            {plural(total, "class", "classes")}
          </p>
          <div className="table-box" aria-busy={pending}>
            <table className="site-table w-full border-collapse text-sm" data-testid="admin-classes">
              <thead>
                <tr>
                  <th scope="col" className="w-[34%] px-3 py-2">Class</th>
                  <th scope="col" className="w-[24%] px-3 py-2">Teacher</th>
                  <th scope="col" className="w-[14%] px-3 py-2 max-sm:hidden">Periods</th>
                  <th scope="col" className="w-[14%] px-3 py-2 max-sm:hidden">Students</th>
                  <th scope="col" className="w-[14%] px-3 py-2 max-sm:hidden">Last used</th>
                </tr>
              </thead>
              <tbody>
                {classes.map((c) => (
                  <tr key={c.id}>
                    <th scope="row" className="px-3 py-1 align-top font-normal">
                      <label className="flex items-start gap-3 py-1.5">
                        <input
                          type="checkbox"
                          className="mt-0.5 shrink-0"
                          aria-label={`Select ${c.name}, ${c.teacher}`}
                          checked={chosen.some((x) => x.id === c.id)}
                          disabled={!ready}
                          onChange={() => choose(c)}
                        />
                        <span className="min-w-0 font-semibold wrap-anywhere text-slate-900">
                          {c.name}
                          <span className="block font-normal text-slate-600 sm:hidden">{plural(c.students, "student")}</span>
                        </span>
                      </label>
                    </th>
                    <td className="px-3 py-2.5 align-top wrap-anywhere">
                      {c.teacher}
                      {c.teacherOff && <strong className="words-late block">Sign-in is off</strong>}
                    </td>
                    <td className="px-3 py-2.5 align-top wrap-anywhere max-sm:hidden">{periodList(c.periods) || "None"}</td>
                    <td className="px-3 py-2.5 align-top max-sm:hidden">{c.students}</td>
                    <td className="px-3 py-2.5 align-top max-sm:hidden">
                      <RelativeDay value={c.lastUsed} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {classes.length < total && (
            <div className="flex justify-center">
              <button type="button" className={secondaryButtonClass} disabled={!ready || pending} onClick={() => go(search, teacherId, show + CLASS_PAGE)}>
                Show more classes
              </button>
            </div>
          )}
        </>
      )}
      {picked.length > 0 && (
        <div
          role="status"
          data-testid="chosen-classes"
          className="sticky bottom-3 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-navy bg-white px-4 py-2.5 text-sm shadow-[0_4px_16px_rgb(20_26_34/0.2)]"
        >
          <strong className="flex-1 text-navy">{plural(picked.length, "class", "classes")} selected</strong>
          <button type="button" className={smallSecondaryButtonClass} onClick={() => setChosen([])}>
            Clear
          </button>
          <button type="button" className={smallPrimaryButtonClass} onClick={() => setMoving(true)}>
            Choose a teacher
          </button>
        </div>
      )}
      {moving && picked.length > 0 && (
        <MoveClasses
          classes={picked}
          teachers={teachers}
          onOnly={setChosen}
          onClose={() => setMoving(false)}
          onMoved={(batch, to) => {
            setMoved({ batch, classes: picked, to });
            setChosen([]);
            setMoving(false);
          }}
        />
      )}
    </div>
  );
}

function MovedMessage({ moved, onUndone }: { moved: Moved; onUndone: () => void }) {
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const to = calledName(moved.to);
  return (
    <Message kind="good" role="status" testId="classes-moved">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p>
          <strong>{movedSays(moved.classes, to)}</strong> {to} was told in News.
        </p>
        <button
          type="button"
          className={smallSecondaryButtonClass}
          disabled={undoing}
          aria-busy={undoing}
          onClick={async () => {
            setUndoing(true);
            setError(null);
            const r = await undoMove(moved.batch).catch(() => ({ error: "Couldn’t undo it. Check your connection and try again." }));
            setUndoing(false);
            if (r.error) setError(r.error);
            else onUndone();
          }}
        >
          {undoing ? "Undoing…" : "Undo"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-red-800">
          {error}
        </p>
      )}
    </Message>
  );
}
