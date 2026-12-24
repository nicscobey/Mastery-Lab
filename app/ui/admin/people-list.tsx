"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { RelativeDay } from "@/app/ui/relative-day";
import { inStemwise, kindWord, plural, type PeopleCounts, type PersonKind, type PersonRow } from "@/lib/admin-people";
import { adminPersonPath } from "@/lib/paths";

// Admin › People: everyone in the school, search first. The search is in the
// address, so Back from someone's page comes back to the same list.

const KINDS: { id: PersonKind | null; label: string }[] = [
  { id: null, label: "Everyone" },
  { id: "student", label: "Students" },
  { id: "teacher", label: "Teachers" },
  { id: "observer", label: "Observers" },
];
export const PAGE = 50;

export function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-4 text-slate-600" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.5 13.5 3.5 3.5" />
    </svg>
  );
}

function addressOf(q: string, kind: PersonKind | null, show: number) {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (kind) p.set("kind", kind);
  if (show > PAGE) p.set("show", String(show));
  const s = p.toString();
  return s ? `/admin?${s}` : "/admin";
}

export function PeopleList({ people, counts, search, kind: shownKind, show, children }: {
  people: PersonRow[];
  counts: PeopleCounts;
  search: string;
  kind: PersonKind | null;
  show: number;
  /** Between the search and the list, while nothing is searched for. */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const ready = useInBrowser();
  const [typed, setTyped] = useState(search);
  // Kept here, so typing right after choosing one doesn't go back to the one before.
  const [kind, setKind] = useState(shownKind);
  const [pending, start] = useTransition();
  // Typed, and not looked for yet.
  const [waiting, setWaiting] = useState(false);
  // The address changed some other way (Back, or "← People"): show what it says.
  const [seen, setSeen] = useState({ search, shownKind });
  if (!pending && (seen.search !== search || seen.shownKind !== shownKind)) {
    setSeen({ search, shownKind });
    if (typed.trim() !== search && !waiting) setTyped(search);
    if (!waiting) setKind(shownKind);
  }
  const go = (q: string, k: PersonKind | null, n = PAGE) => {
    setWaiting(false);
    setKind(k);
    start(() => router.replace(addressOf(q.trim(), k, n), { scroll: false }));
  };
  // A moment after the last key. Leaving the page before that and coming back looks it up then.
  const lookUp = useEffectEvent(() => go(typed, kind));
  useEffect(() => {
    if (!waiting) return;
    const wait = setTimeout(lookUp, 250);
    return () => clearTimeout(wait);
  }, [waiting, typed]);
  const total = counts[shownKind ?? "all"];
  return (
    <div className="space-y-4">
      <form
        role="search"
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          go(typed, kind);
        }}
      >
        <div className="relative min-w-0 flex-1 basis-64">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
            <SearchIcon />
          </span>
          <input
            type="search"
            className="box-input block w-full py-2 pr-3 pl-9"
            aria-label="Find a person"
            placeholder="Name, email, class or student"
            maxLength={200}
            value={typed}
            disabled={!ready}
            onChange={(e) => {
              setTyped(e.target.value);
              setWaiting(true);
            }}
          />
        </div>
        <div className="segments max-sm:w-full" role="group" aria-label="Show">
          {KINDS.map((k) => (
            <button key={k.label} type="button" className="segment px-3 max-sm:flex-1 max-sm:px-1" aria-pressed={kind === k.id} disabled={!ready} onClick={() => go(typed, k.id)}>
              {k.label}
            </button>
          ))}
        </div>
      </form>
      {!search && children}
      <p className="text-sm text-slate-600" aria-live="polite" data-testid="people-count">
        {search ? plural(total, "match", "matches") : plural(total, "person", "people")}
      </p>
      {total === 0 ? (
        <NoOne
          search={search}
          elsewhere={shownKind ? counts.all : 0}
          onElsewhere={() => go(typed, null)}
          onAll={() => {
            setTyped("");
            go("", null);
          }}
        />
      ) : (
        <>
          <div className="table-box" aria-busy={pending}>
            <table className="site-table w-full border-collapse text-sm" data-testid="people">
              <thead>
                <tr>
                  <th scope="col" className="w-[32%] px-3 py-2">Name</th>
                  <th scope="col" className="w-[30%] px-3 py-2 max-sm:hidden">Email</th>
                  <th scope="col" className="w-[23%] px-3 py-2 max-sm:hidden">In STEMwise</th>
                  <th scope="col" className="w-[15%] px-3 py-2">Last here</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="px-3 py-2 align-top font-normal">
                      <Link href={adminPersonPath(p.id)} className="font-semibold wrap-anywhere text-brand-700 underline underline-offset-2">
                        {p.name}
                      </Link>
                      <span className="block text-slate-600">{kindWord(p)}</span>
                      <span className="block wrap-anywhere text-slate-600 sm:hidden">{inStemwise(p)}</span>
                    </th>
                    <td className="px-3 py-2 align-top wrap-anywhere max-sm:hidden">{p.email}</td>
                    <td className="px-3 py-2 align-top max-sm:hidden">{inStemwise(p)}</td>
                    <td className="px-3 py-2 align-top">
                      <RelativeDay value={p.lastHere} />
                      {p.off && <strong className="words-late block">Sign-in is off</strong>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {people.length < total && (
            <div className="flex justify-center">
              <button type="button" className={secondaryButtonClass} disabled={!ready || pending} onClick={() => go(search, kind, show + PAGE)}>
                Show more people
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function NoOne({ search, elsewhere, onElsewhere, onAll }: { search: string; elsewhere: number; onElsewhere: () => void; onAll: () => void }) {
  if (search && elsewhere > 0) {
    return (
      <div className="panel px-4 py-6 text-sm" data-testid="no-one">
        <p className="text-base font-semibold text-navy">No match here, but {plural(elsewhere, "person matches", "people match")} under Everyone</p>
        <button type="button" className={`${secondaryButtonClass} mt-4`} onClick={onElsewhere}>
          Search everyone
        </button>
      </div>
    );
  }
  return (
    <div className="panel px-4 py-6 text-sm" data-testid="no-one">
      <p className="text-base font-semibold text-navy">{search ? `No one matches “${search}”` : "No one here yet"}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
        <li>Try just the last name, or part of the email.</li>
        <li>Someone who has never signed in isn&apos;t here yet. A student makes an account, then types a class code.</li>
        <li>A teacher shows up once they accept their invitation.</li>
      </ul>
      <button type="button" className={`${secondaryButtonClass} mt-4`} onClick={onAll}>
        Show everyone
      </button>
    </div>
  );
}
