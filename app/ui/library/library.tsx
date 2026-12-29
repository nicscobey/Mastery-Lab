"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { KindIcon } from "@/app/ui/kind-tag";
import { ToastProvider } from "@/app/ui/toast";
import { isExtra, KINDS, type LibraryItem, type LibraryKind } from "@/lib/library/kinds";
import { recommend, type LibraryClass, type Recommended } from "@/lib/library/place";
import { searchLibrary } from "@/lib/library/search";
import { libraryItemPath } from "@/lib/paths";
import { subjectLabel } from "@/lib/school-year";
import { AddButton } from "./add-button";
import { changeAddress, IntoBar, useInto, type Into } from "./into";
import { iconOf, InClasses, KindLine } from "./parts";

// The library's page (docs/library-design.md §2): a search box, and under it
// either what was found or, before anything's asked for, what's recommended
// and what there is to browse. The search is in the address, so Back from an
// item comes back to it.

const SHORT = 30;
const TRY = ["balancing lab", "limiting reactants", "students flip the ratio"];

/** What the button beside it opens. */
const lookInside = (kind: LibraryKind) => (kind === "notes" ? "See the slides" : kind === "test" ? "See what it asks" : "See the questions");

export function Library(props: { items: LibraryItem[]; classes: LibraryClass[] }) {
  return (
    <ToastProvider>
      <Page {...props} />
    </ToastProvider>
  );
}

function Page({ items, classes }: { items: LibraryItem[]; classes: LibraryClass[] }) {
  const params = useSearchParams();
  const into = useInto(classes);
  const [text, setText] = useState(params.get("q") ?? "");
  const heading = useRef<HTMLHeadingElement>(null);
  const kind = params.get("kind");
  const subject = params.get("subject");
  const group = params.get("part");
  const short = params.get("time") === "short";
  const ready = params.get("ready") === "1";
  const asking = text.trim() !== "" || kind || subject || group || short || ready;

  // Back and Forward change the address under the box.
  useEffect(() => {
    const moved = () => setText(new URLSearchParams(window.location.search).get("q") ?? "");
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, []);

  /** From the first page to a list: a step Back undoes, and the list's heading is read out. */
  const browse = (next: Record<string, string | null>) => {
    if (next.q) setText(next.q);
    changeAddress(next, true);
    requestAnimationFrame(() => heading.current?.focus());
  };
  const clear = () => {
    setText("");
    changeAddress({ q: null, kind: null, subject: null, part: null, time: null, ready: null }, true);
  };

  return (
    <>
      {into && <IntoBar into={into} />}
      <form
        role="search"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          heading.current?.focus();
        }}
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-slate-600">
          <circle cx="9" cy="9" r="5.5" />
          <path d="m13.5 13.5 4 4" />
        </svg>
        <input
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            changeAddress({ q: e.target.value.trim() || null });
          }}
          aria-label="Search the library"
          placeholder="Search a topic, a skill or a standard"
          autoComplete="off"
          maxLength={100}
          className="box-input block w-full py-3 pr-3 pl-11"
        />
      </form>
      <p className="mt-2 text-sm text-slate-600">
        Plain words work:{" "}
        {TRY.map((t, i) => (
          <span key={t}>
            {i > 0 && ", "}
            <button type="button" onClick={() => browse({ q: t })} className="font-medium text-brand-700 underline hover:text-brand-800">
              {t}
            </button>
          </span>
        ))}
      </p>
      <div className="mt-6">
        {asking ? (
          <Results {...{ items, classes, into, text, heading, kind, subject, group, short, ready }} onClear={clear} />
        ) : (
          <First items={items} classes={classes} into={into} onBrowse={browse} />
        )}
      </div>
    </>
  );
}

// --- Before anything's asked for ---------------------------------------------------

function First({ items, classes, into, onBrowse }: { items: LibraryItem[]; classes: LibraryClass[]; into: Into | null; onBrowse: (next: Record<string, string>) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const all = (into ? [recommend(into.cls, items, into.unitId)] : classes.map((c) => recommend(c, items))).filter((r): r is Recommended => r !== null);
  const rec = all.find((r) => r.classId === picked) ?? all[0];
  const name = (classId: string) => classes.find((c) => c.id === classId)?.name ?? "";
  const subjects = [...new Set(items.map((x) => x.subject))];
  return (
    <div className="space-y-8">
      {rec && (
        <section aria-labelledby="recommended" data-testid="library-recommended">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="recommended" className="text-lg font-bold text-navy">
                {into ? "For this class" : "Recommended for you"}
              </h2>
              <p className="text-sm text-slate-600">
                {rec.unit ? `Because ${name(rec.classId)} is on “${rec.unit}”.` : `You can add these to ${name(rec.classId)} now. We couldn’t tell more from the unit’s name.`}
              </p>
            </div>
            {all.length > 1 && (
              <div role="group" aria-label="Class" className="flex flex-wrap gap-1.5">
                {all.map((r) => (
                  <button key={r.classId} type="button" aria-pressed={r === rec} onClick={() => setPicked(r.classId)} className="chip">
                    {name(r.classId)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <ItemList items={rec.items.map((item) => ({ item, why: null }))} classes={classes} into={into} />
        </section>
      )}
      {subjects.map((s) => {
        const groups = [...new Set(items.filter((x) => x.subject === s).map((x) => x.group))];
        return (
          <section key={s} aria-label={`Browse ${subjectLabel(s)}`}>
            <h2 className="mb-3 text-lg font-bold text-navy">Browse {subjectLabel(s).toLowerCase()}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {groups.map((g) => {
                const inIt = items.filter((x) => x.subject === s && x.group === g && !isExtra(x.kind));
                return <Tile key={g} name={g} line={[...new Set(inIt.map((x) => x.topics[0]))].join(", ")} count={inIt.length} onClick={() => onBrowse({ subject: s, part: g })} />;
              })}
            </ul>
          </section>
        );
      })}
      <section aria-label="Browse by kind">
        <h2 className="mb-3 text-lg font-bold text-navy">Browse by kind</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(KINDS) as LibraryKind[]).map((k) => (
            <Tile key={k} icon={<KindIcon kind={iconOf(k)} />} name={KINDS[k].many} line={KINDS[k].about} count={items.filter((x) => x.kind === k).length} onClick={() => onBrowse({ kind: k })} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function Tile({ icon, name, line, count, onClick }: { icon?: React.ReactNode; name: string; line: string; count: number; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="panel flex h-full w-full flex-col justify-start px-4 py-3 text-left hover:bg-gray">
        <span className="flex w-full items-center gap-2 font-semibold text-navy">
          {icon}
          {name}
          <span className="ml-auto text-sm font-normal text-slate-600 tabular-nums">
            {count}
            <span className="sr-only"> in the library</span>
          </span>
        </span>
        <span className="mt-0.5 text-sm text-slate-600">{line}</span>
      </button>
    </li>
  );
}

// --- What was found ------------------------------------------------------------------

type ResultsProps = {
  items: LibraryItem[];
  classes: LibraryClass[];
  into: Into | null;
  text: string;
  heading: React.RefObject<HTMLHeadingElement | null>;
  kind: string | null;
  subject: string | null;
  group: string | null;
  short: boolean;
  ready: boolean;
  onClear: () => void;
};

function Results({ items, classes, into, text, heading, kind, subject, group, short, ready, onClear }: ResultsProps) {
  const mine = useMemo(() => [...new Set(classes.map((c) => c.subject))], [classes]);
  const s = useMemo(() => searchLibrary(text, items, mine), [text, items, mine]);
  const tests = {
    subject: (x: LibraryItem) => !subject || x.subject === subject,
    group: (x: LibraryItem) => !group || x.group === group,
    kind: (x: LibraryItem) => !kind || x.kind === kind,
    short: (x: LibraryItem) => !short || x.minutes <= SHORT,
    ready: (x: LibraryItem) => !ready || x.ready,
  };
  /** What's left when every filter but one is on: what each choice would show. */
  const pool = (k: string | null) => (k && isExtra(k as LibraryKind) && s.kind !== k ? s.extras : s.found);
  const without = (skip: keyof typeof tests | null, k = kind) => pool(k).filter((f) => (Object.keys(tests) as (keyof typeof tests)[]).every((k) => k === skip || tests[k](f.item)));
  const found = without(null);
  const subjects = [...new Set(items.map((x) => x.subject))];
  const narrowed = Boolean(kind || subject || group || short || ready);
  const count = `${found.length} ${found.length === 1 ? "result" : "results"}`;
  const chip = (label: string, n: number | null, on: boolean, next: Record<string, string | null>) => (
    <button key={label} type="button" aria-pressed={on} onClick={() => changeAddress(next)} className="chip">
      {label}
      {n !== null && <span className="font-normal tabular-nums">{n}</span>}
    </button>
  );
  return (
    <section aria-labelledby="found" className="space-y-3">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {subjects.length > 1 && (
          <div role="group" aria-label="Subject" className="flex flex-wrap gap-1.5">
            {chip("All subjects", null, !subject, { subject: null, part: null })}
            {subjects.map((x) => chip(subjectLabel(x), without("subject").filter((f) => f.item.subject === x).length, subject === x, { subject: x, part: null }))}
          </div>
        )}
        <div role="group" aria-label="Kind" className="flex flex-wrap gap-1.5">
          {chip("Every kind", null, !kind, { kind: null })}
          {(Object.keys(KINDS) as LibraryKind[]).map((k) => chip(KINDS[k].many, without("kind", k).filter((f) => f.item.kind === k).length, kind === k, { kind: k }))}
        </div>
        <div role="group" aria-label="More filters" className="flex flex-wrap gap-1.5">
          {chip(`${SHORT} min or less`, null, short, { time: short ? null : "short" })}
          {chip("Can be added now", null, ready, { ready: ready ? null : "1" })}
          {group && (
            <button type="button" onClick={() => changeAddress({ part: null })} aria-pressed className="chip" aria-label={`Only ${group}. Press to show everything.`}>
              {group} <span aria-hidden>✕</span>
            </button>
          )}
        </div>
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="found" ref={heading} tabIndex={-1} className="text-lg font-bold text-navy" data-testid="library-count">
            <span role="status">{count}</span>
          </h2>
          <button type="button" onClick={onClear} className={smallSecondaryButtonClass}>
            Start over
          </button>
        </div>
        {s.read.length > 0 && (
          <p className="text-sm text-slate-600">
            We read that as: {s.read.join(", ")}
            {s.words.length > 0 && `, about “${s.words.join(" ")}”`}.
          </p>
        )}
        {s.notes.map((n) => (
          <p key={n} className="text-sm text-slate-600">
            {n}
          </p>
        ))}
        {s.loose && found.length > 0 && <p className="text-sm text-slate-600">Nothing has every word. These are the closest.</p>}
      </div>
      {found.length > 0 ? (
        <ItemList items={found} classes={classes} into={into} />
      ) : (
        <div className="panel space-y-3 px-5 py-5" data-testid="library-nothing">
          <p className="text-base font-semibold text-navy">Nothing for that yet</p>
          <p className="text-slate-700">
            {s.found.length > 0 && narrowed
              ? "Your filters are hiding what matches."
              : `We looked at names, goals, words, common mistakes and standards. The library has ${subjects.map((x) => subjectLabel(x).toLowerCase()).join(" and ")} so far. Try fewer words, or browse what’s here.`}
          </p>
          {s.found.length > 0 && narrowed ? (
            <button type="button" onClick={() => changeAddress({ kind: null, subject: null, part: null, time: null, ready: null })} className={secondaryButtonClass}>
              Clear the filters
            </button>
          ) : (
            <button type="button" onClick={onClear} className={secondaryButtonClass}>
              Browse the library
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function ItemList({ items, classes, into }: { items: { item: LibraryItem; why: string | null }[]; classes: LibraryClass[]; into: Into | null }) {
  const query = useSearchParams().toString();
  return (
    <ul className="panel divide-y divide-slate-300 overflow-hidden">
      {items.map(({ item, why }) => (
        <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-3" data-testid="library-item">
          <div className="min-w-0 flex-1 basis-72">
            <h3 className="font-semibold">
              <Link href={libraryItemPath(item.id, query)} className="text-navy hover:underline">
                {item.name}
              </Link>
            </h3>
            <KindLine item={item} />
            <p className="mt-1 text-slate-700">{item.summary}</p>
            {why && <p className="mt-1 text-sm text-slate-600">{why}</p>}
            <InClasses item={item} classes={classes} />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:justify-start">
            {item.preview ? (
              <a href={item.preview} className={smallSecondaryButtonClass} aria-label={`${item.kind === "lesson" ? "Play it" : "Preview"}: ${item.name}`}>
                {item.kind === "lesson" ? "Play it" : "Preview"}
              </a>
            ) : (
              <Link href={libraryItemPath(item.id, query)} className={smallSecondaryButtonClass} aria-label={`${lookInside(item.kind)}: ${item.name}`}>
                {lookInside(item.kind)}
              </Link>
            )}
            {item.ready && <AddButton item={item} classes={classes} into={into} />}
          </div>
        </li>
      ))}
    </ul>
  );
}
