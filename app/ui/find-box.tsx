"use client";

import { followLink } from "@/app/ui/way";
import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { MaterialIcon } from "@/app/ui/material-icon";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { classPlaces, findPlaces, findRows, findStudents, namesStudent, homePlaces, pieceOf, wordNote, type FindIndex, type FindRow, type InsideHit } from "@/lib/find";
import { KIND_NAMES } from "@/lib/materials";
import { archiveMaterials } from "@/lib/materials-actions";
import { KINDS } from "@/lib/library/kinds";
import type { Found as LibraryFound } from "@/lib/library/search";
import { classMaterialsPath, libraryItemPath, libraryPath, studentPath } from "@/lib/paths";

// The Find box (docs/materials-design.md §3), at the top of a class's pages and
// on Home. It opens with what was changed last, looks everywhere at once (this
// class, inside questions and instructions, pages and settings, students, other
// classes, archived things), and always ends with somewhere to go.

const SHOWN = { here: 6, elsewhere: 4, home: 8, students: 4, archived: 3, recent: 5, library: 3 };
/** After typing stops this long, the server looks inside things. */
const PAUSE_MS = 250;

/** Looks in the library: loaded with everything in it the first time the box opens. */
type LookInLibrary = (query: string) => LibraryFound[];
const loadLibrary = async (): Promise<LookInLibrary> => {
  const [{ LIBRARY }, { searchLibrary }] = await Promise.all([import("@/lib/library/items"), import("@/lib/library/search")]);
  return (query) => {
    const s = searchLibrary(query, LIBRARY);
    // Only what has every word: a kind alone ("lab") would bring everything.
    return s.words.length === 0 || s.loose ? [] : s.found;
  };
};

type Inside = { q: string; hits: InsideHit[]; questions: FindRow[]; failed: boolean };

async function ask<T>(query: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`/api/find?${new URLSearchParams(query)}`, { signal });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as T;
}

export function FindBox({ courseId = null, helper = false, className = "" }: { /** Null: on Home, in every class. */ courseId?: string | null; helper?: boolean; className?: string }) {
  const id = useId();
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [index, setIndex] = useState<FindIndex | null>(null);
  const [failed, setFailed] = useState(false);
  const [inside, setInside] = useState<Inside | null>(null);
  const [back, setBack] = useState<Record<string, "busy" | "done" | string>>({});
  const [library, setLibrary] = useState<LookInLibrary | null>(null);
  const q = text.trim();
  const inClass: Record<string, string> = courseId ? { class: courseId } : {};

  const load = () => {
    setFailed(false);
    ask<FindIndex>(inClass).then(setIndex, () => setFailed(true));
  };
  const show = () => {
    if (open) return;
    setOpen(true);
    // Read again each time it opens: something may have been made since.
    load();
    // Without it, everything else is still found.
    if (!helper && !library) loadLibrary().then((look) => setLibrary(() => look), () => {});
  };
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open || q.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      ask<Omit<Inside, "q" | "failed">>({ ...(courseId ? { class: courseId } : {}), q }, stop.signal)
        .then((r) => setInside({ ...r, q, failed: false }))
        .catch(() => {
          if (!stop.signal.aborted) setInside({ q, hits: [], questions: [], failed: true });
        });
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [open, q, courseId]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const bringBack = async (row: FindRow) => {
    setBack((b) => ({ ...b, [row.id]: "busy" }));
    const r = await reach(archiveMaterials(row.courseId, [{ id: row.id, refId: row.refId, kind: row.kind, title: row.title }], false));
    setBack((b) => ({ ...b, [row.id]: r.error ?? "done" }));
    if (!r.error) load();
  };

  /** Down and up go from the box through what was found. */
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      close();
      input.current?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const stops = [input.current!, ...(box.current?.querySelectorAll<HTMLElement>("[data-found]") ?? [])];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = stops[at + (e.key === "ArrowDown" ? 1 : -1)];
    if (at < 0 || !next) return;
    e.preventDefault();
    next.focus();
  };

  // --- What was found -------------------------------------------------------------

  const answered = q.length < 2 || inside?.q === q;
  const hits = new Map((inside?.q === q ? inside.hits : []).map((h) => [h.id, h]));
  const hitIds = new Set(hits.keys());
  const questions = inside?.q === q ? inside.questions : [];
  /** The server's questions join the class's own things, or on Home every class's. */
  const withQuestions = (rows: FindRow[], mine: boolean) => (mine ? [...rows, ...questions] : rows);
  const here = index ? findRows(withQuestions(index.here, courseId !== null), q, hitIds) : [];
  const others = index ? findRows(withQuestions(index.elsewhere, courseId === null), q, hitIds) : [];
  const live = here.filter((r) => r.state !== "archived");
  const otherLive = others.filter((r) => r.state !== "archived");
  const archived = [...here, ...others].filter((r) => r.state === "archived");
  const places = findPlaces(courseId ? [...classPlaces(courseId, helper), ...homePlaces] : homePlaces, q);
  const students = findStudents(index?.students ?? [], q);
  const note = wordNote(q);
  const inLibrary = q && library ? library(q) : [];
  const nothing = q !== "" && inLibrary.length + live.length + otherLive.length + archived.length + places.length + students.length === 0;
  const recent = [...(index ? (courseId ? index.here : index.elsewhere) : [])]
    .filter((r) => r.state !== "archived" && r.kind !== "heading" && r.kind !== "text")
    .sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt))
    .slice(0, SHOWN.recent);
  const lists =
    courseId && !helper
      ? [
          { label: "Everything", href: classMaterialsPath(courseId) },
          { label: "Not in a unit", href: classMaterialsPath(courseId, { unit: "none" }) },
          { label: "Not finished", href: classMaterialsPath(courseId, { show: "unfinished" }) },
          { label: "Hidden", href: classMaterialsPath(courseId, { show: "hidden" }) },
          { label: "Archived", href: classMaterialsPath(courseId, { show: "archived" }) },
          { label: "Questions", href: classMaterialsPath(courseId, { kind: "questions" }) },
        ]
      : [];

  const row = (r: FindRow, where: "class" | "course") => (
    <FoundRow key={`${r.kind}-${r.id}`} r={r} q={q} hit={hits.get(r.id)} place={where === "class" ? (r.unit ?? (r.takesUnit ? "No unit" : null)) : r.course} onGo={close} back={r.state === "archived" && r.canArchive ? (back[r.id] ?? "") : null} onBack={() => void bringBack(r)} />
  );
  const studentsFirst = namesStudent(students, q);
  const studentRows = students.length > 0 && (
    <Group title="Students">
      {students.slice(0, SHOWN.students).map((s) => (
        <Found key={`${s.id}-${s.courseId}-${s.place}`} href={studentPath(s.courseId, s.id)} onGo={close} name={s.name} line={s.place} />
      ))}
    </Group>
  );
  const placeholder = courseId ? "Find anything in this class" : "Find anything in your classes";

  return (
    <div ref={box} onKeyDown={arrows} className={`relative ${className}`} data-testid="find">
      <form
        role="search"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          if (!q) return;
          if (courseId && !helper && live.length + archived.length > 0) {
            close();
            followLink();
            router.push(classMaterialsPath(courseId, { q }));
          } else box.current?.querySelector<HTMLElement>("[data-found]")?.focus();
        }}
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-600">
          <circle cx="9" cy="9" r="5.5" />
          <path d="m13.5 13.5 4 4" />
        </svg>
        <input
          ref={input}
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            show();
          }}
          onFocus={show}
          onClick={show}
          aria-label={placeholder}
          aria-expanded={open}
          aria-controls={id}
          role="combobox"
          aria-haspopup="dialog"
          autoComplete="off"
          maxLength={100}
          placeholder={placeholder}
          className="box-input block w-full py-1.5 pr-2 pl-9 text-sm"
        />
      </form>
      {open && (
        <div
          id={id}
          role="region"
          aria-label="What was found"
          className="paper absolute top-full right-0 z-50 mt-1 max-h-[min(70dvh,40rem)] w-full overflow-y-auto rounded-lg border border-navy bg-white text-left text-sm shadow-[0_8px_28px_rgb(20_26_34/0.28)] sm:w-[34rem] sm:max-w-[calc(100vw-2rem)]"
          data-testid="find-panel"
        >
          {failed && !index ? (
            <div role="alert" className="px-4 py-4">
              <p>Couldn&rsquo;t look. Check your connection.</p>
              <button type="button" onClick={load} className={`${smallSecondaryButtonClass} mt-2`}>
                Try again
              </button>
            </div>
          ) : !index ? (
            <p role="status" className="px-4 py-4 text-slate-600">
              Looking…
            </p>
          ) : (
            <>
              {q === "" ? (
                recent.length > 0 && <Group title="What was changed last">{recent.map((r) => row(r, courseId ? "class" : "course"))}</Group>
              ) : (
                <>
                  {note && (
                    <p role="status" className="bg-gray px-4 py-2.5 font-medium text-slate-900">
                      {note}
                    </p>
                  )}
                  {studentsFirst && studentRows}
                  {live.length > 0 && <Group title="In this class">{live.slice(0, SHOWN.here).map((r) => row(r, "class"))}</Group>}
                  {courseId && !helper && live.length > SHOWN.here && (
                    <div className="px-4 py-2.5">
                      <Link href={classMaterialsPath(courseId, { q })} onClick={close} data-found className={smallSecondaryButtonClass}>
                        See all {live.length} in Materials
                      </Link>
                    </div>
                  )}
                  {places.length > 0 && (
                    <Group title="Pages and settings">
                      {places.map((p) => (
                        <Found key={p.name + p.href} href={p.href} onGo={close} name={p.name} line={p.about} />
                      ))}
                    </Group>
                  )}
                  {!studentsFirst && studentRows}
                  {otherLive.length > 0 && <Group title={courseId ? "In your other classes" : "In your classes"}>{otherLive.slice(0, courseId ? SHOWN.elsewhere : SHOWN.home).map((r) => row(r, "course"))}</Group>}
                  {inLibrary.length > 0 && (
                    <>
                      <Group title="In the library">
                        {inLibrary.slice(0, SHOWN.library).map(({ item }) => (
                          <Found key={item.id} href={libraryItemPath(item.id, new URLSearchParams({ q, ...inClass }).toString())} onGo={close} name={item.name} line={`${KINDS[item.kind].one} from STEMwise${item.ready ? "" : " · Preview only"}`} />
                        ))}
                      </Group>
                      {inLibrary.length > SHOWN.library && (
                        <div className="px-4 py-2.5">
                          <Link href={libraryPath(courseId ? { courseId } : null, { q })} onClick={close} data-found className={smallSecondaryButtonClass}>
                            See all {inLibrary.length} in the library
                          </Link>
                        </div>
                      )}
                    </>
                  )}
                  {archived.length > 0 && <Group title="Archived">{archived.slice(0, SHOWN.archived).map((r) => row(r, r.courseId === courseId ? "class" : "course"))}</Group>}
                  {!answered && (
                    <p role="status" className="px-4 py-3 text-slate-600">
                      Looking inside questions and instructions…
                    </p>
                  )}
                  {inside?.q === q && inside.failed && (
                    <p role="alert" className="px-4 py-3 text-red-700">
                      Couldn&rsquo;t look inside questions and instructions. Check your connection.
                    </p>
                  )}
                  {nothing && answered && (
                    <div className="px-4 py-4" role="status" data-testid="find-nothing">
                      <p className="text-base font-semibold text-navy">Nothing has “{q}” in it</p>
                      <p className="mt-1 text-slate-700">
                        {helper ? "We looked in the work, pages and students you can see." : "We looked in all your classes, in archived things, and inside questions and instructions."} Try one word from it
                        {lists.length > 0 ? ", or pick a list below" : ""}.
                      </p>
                    </div>
                  )}
                </>
              )}
              {q === "" && recent.length === 0 && <p className="px-4 py-4 text-slate-700">Nothing has been made here yet. Type to find a page, a setting or a student.</p>}
              {lists.length > 0 && (
                <div className="border-t border-itemline px-4 py-3">
                  <h3 className="mb-2 font-bold text-navy">Or look in Materials</h3>
                  <div className="flex flex-wrap gap-2">
                    {lists.map((l) => (
                      <Link key={l.label} href={l.href} onClick={close} data-found className={smallSecondaryButtonClass}>
                        {l.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
              {!courseId && (
                <div className="border-t border-itemline px-4 py-3">
                  <Link href="/classes" onClick={close} data-found className={smallSecondaryButtonClass}>
                    See all your classes
                  </Link>
                </div>
              )}
            </>
          )}
          <div className="border-t border-itemline px-4 py-2 text-right sm:hidden">
            <button type="button" onClick={close} className={smallSecondaryButtonClass}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="border-b border-itemline bg-weekgray px-4 py-1.5 font-bold text-navy not-first:border-t">{title}</h3>
      <ul className="divide-y divide-slate-200">{children}</ul>
    </section>
  );
}

const foundClass = "block min-w-0 flex-1 rounded-md px-4 py-2 hover:bg-gray focus-visible:bg-gray";

function Found({ href, name, line, onGo }: { href: string; name: string; line: string; onGo: () => void }) {
  return (
    <li>
      <Link href={href} onClick={onGo} data-found className={foundClass}>
        <span className="block font-semibold text-navy">{name}</span>
        <span className="block text-slate-700">{line}</span>
      </Link>
    </li>
  );
}

function FoundRow({ r, q, hit, place, back, onGo, onBack }: { r: FindRow; q: string; hit: InsideHit | undefined; place: string | null; /** Null: it can't be brought back here. */ back: "busy" | "done" | string | null; onGo: () => void; onBack: () => void }) {
  const titled = r.title.toLowerCase().includes(q.toLowerCase());
  const piece = q && !titled ? (hit ? { where: hit.where, part: pieceOf(hit.text, q) } : r.inside ? { where: "In it:", part: pieceOf(r.inside, q) } : null) : null;
  // A heading or text has no page: Materials shows it, with its menu.
  const href = r.href ?? classMaterialsPath(r.courseId, { kind: "text", q: r.title.slice(0, 60) });
  const words = r.state === "scheduled" ? null : r.state === "shown" ? (r.words === "Yes" ? "Students see it" : r.words) : r.state === "hidden" ? "Hidden from students" : r.state === "used" || r.state === "archived" ? null : r.words;
  const inner = (
    <span className="flex items-start gap-3">
      <span className="pt-0.5 text-navy">
        <MaterialIcon kind={r.kind} />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-navy [overflow-wrap:anywhere]">
          {r.title}
          {r.outside && <span aria-hidden> ↗</span>}
        </span>
        <span className="block text-slate-700">
          {[KIND_NAMES[r.kind], place].filter(Boolean).join(" · ")}
          {words && (
            <>
              {" · "}
              <span className={r.state === "unfinished" ? "font-semibold text-amber-800" : ""}>{words}</span>
            </>
          )}
          {r.state === "scheduled" && r.from && (
            <>
              {" · Shows "}
              <LocalTime value={r.from} weekday />
            </>
          )}
        </span>
        {piece?.part && (
          <span className="block text-slate-700">
            {piece.where} “{piece.part.before}
            <mark className="rounded-[2px] bg-gold/50 text-inherit">{piece.part.hit}</mark>
            {piece.part.after}”
          </span>
        )}
        {back !== null && back !== "" && back !== "busy" && back !== "done" && (
          <span role="alert" className="block text-red-700">
            {back}
          </span>
        )}
      </span>
    </span>
  );
  return (
    <li className="flex items-center gap-2" data-testid="found" data-kind={r.kind}>
      {r.outside ? (
        <a href={href} target="_blank" rel="noopener noreferrer" onClick={onGo} data-found className={foundClass}>
          {inner}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <Link href={href} prefetch={false} onClick={onGo} data-found className={foundClass}>
          {inner}
        </Link>
      )}
      {back !== null && (
        <button type="button" onClick={onBack} disabled={back === "busy"} aria-label={`Bring back ${r.title}`} className={`${smallSecondaryButtonClass} mr-3 shrink-0`}>
          {back === "busy" ? "Bringing back…" : "Bring back"}
        </button>
      )}
    </li>
  );
}
