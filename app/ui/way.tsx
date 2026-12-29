"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { parseCookies, signedInAs } from "@/lib/student-view";
import { arrive, kindOf, nameOf, pathOf, stopName, tabTitle, withRecent, withoutPages, worthListing, type How, type Recent, type Stop } from "@/lib/way";

// Finding your way (docs/wayfinding-design.md). One piece on every signed-in
// page notes how someone got there and what the page calls itself, so the way
// back, the browser tab, the menu and Recent all say the same thing. The way
// is kept for this browser tab, Recent for this browser; signing out clears both.

type Held = { person: string | null; way: Stop[]; recent: Recent[]; under: Record<string, string> };

const EMPTY: Held = { person: null, way: [], recent: [], under: {} };
let held = EMPTY;
/** The way as it was at each page, for the browser's Back and Forward. */
let ways: Record<string, Stop[]> = {};
let pressed: { how: How; path: string | null; at: number } | null = null;
/** An arrival nothing was pressed for, as it was before. The app can draw the page before it's known that the browser's Back opened it. */
let unasked: { path: string; way: Stop[]; before: Stop[] | undefined; at: number } | null = null;
/** Coming back: how far down that page was. */
let goTo: { path: string; y: number } | null = null;
/** Recent isn't kept in student view: it would be the Test student's. */
let keepsRecent = false;

const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
function set(next: Partial<Held>) {
  held = { ...held, ...next };
  listeners.forEach((f) => f());
}
const useHeld = () => useSyncExternalStore(subscribe, () => held, () => EMPTY);

// Kept in the browser. Private windows can refuse; then it's only for this page.
const WAY = "stemwise-way:";
const RECENT = "stemwise-recent:";
function read<T>(store: () => Storage, key: string): T | null {
  try {
    return JSON.parse(store().getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function write(store: () => Storage, key: string, value: unknown) {
  try {
    store().setItem(key, JSON.stringify(value));
  } catch {}
}
function clear(store: () => Storage, prefix: string, except?: string) {
  try {
    for (const key of Object.keys(store())) if (key.startsWith(prefix) && key !== except) store().removeItem(key);
  } catch {}
}
const tab = () => window.sessionStorage;
const browser = () => window.localStorage;

/** At sign-out: the next person at this computer sees nothing of this one's. */
export function forgetWay() {
  // Emptied here too, or the page writes it back as it goes.
  held = EMPTY;
  ways = {};
  clear(tab, WAY);
  clear(browser, RECENT);
}

/** Who is signed in now. Someone else can be since this page loaded, from another tab: nothing they open is kept under the first one's name. */
const signedIn = () => signedInAs(parseCookies(document.cookie));

const keepWay = () => {
  if (!held.person || signedIn() !== held.person) return;
  const kept = Object.entries(ways).slice(-30);
  ways = Object.fromEntries(kept);
  write(tab, WAY + held.person, { way: held.way, ways });
};

const address = () => window.location.pathname + window.location.search;

/** On its way out, the page's address (its filters are in it) and how far down it is. */
function leaving() {
  const here = held.way.at(-1);
  if (!here || pathOf(here.href) !== window.location.pathname) return;
  held = { ...held, way: [...held.way.slice(0, -1), { ...here, href: address(), y: window.scrollY }] };
  ways[window.location.pathname] = held.way;
}

function arrived(person: string, path: string) {
  const now = signedIn();
  if (held.person !== null && now !== null && now !== person) {
    // Someone else signed in from another tab, and this one still has the first one's menu: it starts over as theirs.
    window.location.reload();
    return;
  }
  let how: How = "same";
  if (held.person !== person) {
    // The first page since this browser tab loaded one: after a reload, or a link that loads the page whole.
    const kept = read<{ way: Stop[]; ways: Record<string, Stop[]> }>(tab, WAY + person);
    ways = kept?.ways ?? {};
    held = { ...held, person, way: kept?.way ?? [], recent: keepsRecent ? (read<Recent[]>(browser, RECENT + person) ?? []) : [] };
    const last = held.way.at(-1);
    const type = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type;
    const from = document.referrer.startsWith(window.location.origin) ? new URL(document.referrer).pathname : null;
    how = type === "back_forward" ? "back" : last && from === pathOf(last.href) ? "link" : "fresh";
  } else if (pressed && (pressed.path === path || Date.now() - pressed.at < 15_000)) how = pressed.how;
  unasked = how === "same" && !pressed ? { path, way: held.way, before: ways[path], at: Date.now() } : null;
  pressed = null;
  const way = arrive(held.way, address(), how, ways[path]);
  // Put last again, so the pages opened longest ago are the ones forgotten.
  delete ways[path];
  ways[path] = way;
  set({ way });
  keepWay();
  const back = goTo?.path === path ? goTo.y : 0;
  goTo = null;
  return back > 0 ? scrollBack(back) : undefined;
}

/** Down to where the page was, as soon as it's long enough again; not if they've moved it themselves. */
function scrollBack(y: number) {
  const until = Date.now() + 3_000;
  let next = 0;
  const stop = () => {
    cancelAnimationFrame(next);
    for (const e of ["wheel", "touchstart", "keydown", "pointerdown"]) window.removeEventListener(e, stop);
  };
  const step = () => {
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) > 1 && Date.now() < until) next = requestAnimationFrame(step);
    else stop();
  };
  for (const e of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(e, stop, { passive: true });
  step();
  return stop;
}

const showing = (el: Element) => el.getClientRects().length > 0;

/** Reads the page's own name as soon as it's there, and again if it changes. Pages kept in the background don't count. */
function watchName(path: string) {
  let heading: Element | null = null;
  let strip: Element | null = null;
  let timer = 0;
  let title = "";
  const look = () => {
    timer = 0;
    if (pathOf(address()) !== path) return;
    if (!heading?.isConnected) heading = [...document.querySelectorAll(".app-content h1")].find(showing) ?? null;
    if (!strip?.isConnected) strip = [...document.querySelectorAll("[data-class-name]")].find(showing) ?? null;
    // Admin's pages are the tabs of one: the open tab is the page's name.
    const part = path.startsWith("/admin") ? heading?.closest(".page-top")?.querySelector(".page-tabs [aria-current]") : null;
    const name = heading ? nameOf(path, (part ?? heading).textContent ?? "") : "";
    const here = held.way.at(-1);
    if (!name || !here || pathOf(here.href) !== path) return;
    // A page that isn't there isn't a place to go back to, and leaves the list.
    if (heading!.hasAttribute("data-no-name")) {
      const recent = held.recent.filter((r) => pathOf(r.href) !== path);
      if (keepsRecent && recent.length < held.recent.length) {
        set({ recent });
        write(browser, RECENT + held.person, recent);
      }
      return;
    }
    const classId = strip?.getAttribute("data-class-id") ?? null;
    const className = strip?.getAttribute("data-class-name") ?? null;
    title = tabTitle(name, part ? (heading!.textContent ?? null) : className);
    // The live view counts in its title.
    if (document.title !== title && !heading!.closest("[data-own-title]")) document.title = title;
    if (here.name === name && here.className === className && here.classId === classId) return;
    if (signedIn() !== held.person) return;
    set({ way: [...held.way.slice(0, -1), { ...here, name, classId, className }] });
    ways[path] = held.way;
    keepWay();
    if (keepsRecent && worthListing(path)) {
      const kind = heading!.closest(".page-top")?.querySelector("[data-kind-tag]")?.getAttribute("title") ?? kindOf(path);
      // Other browser tabs add to the same list.
      const recent = withRecent(read<Recent[]>(browser, RECENT + held.person) ?? held.recent, { href: address(), name, kind, className });
      set({ recent });
      write(browser, RECENT + held.person, recent);
    }
  };
  // Until the page has a name it's looked for at once; after that a few times a second is plenty, even on a page that never sits still.
  const soon = () => {
    if (!timer) timer = window.setTimeout(look, heading?.isConnected ? 400 : 30);
  };
  const watch = new MutationObserver(soon);
  watch.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  look();
  return () => {
    clearTimeout(timer);
    watch.disconnect();
  };
}

/** Once, on every signed-in page. */
export function WayKeeper({ person, recent }: { person: string; recent: boolean }) {
  const path = usePathname();
  useLayoutEffect(() => {
    keepsRecent = recent;
    return arrived(person, path);
  }, [person, path, recent]);
  useEffect(() => watchName(path), [path]);

  useEffect(() => {
    // Someone else's, from before on this computer. Not in student view: the teacher's list is waiting for them.
    if (recent) {
      clear(browser, RECENT, RECENT + person);
      clear(tab, WAY, WAY + person);
    }
    const press = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (link.origin !== window.location.origin) return;
      leaving();
      const said = link.closest("[data-way]")?.getAttribute("data-way") as How | null | undefined;
      pressed = { how: said ?? (link.closest(".app-nav") ? "fresh" : "link"), path: link.pathname, at: Date.now() };
    };
    const back = () => {
      const path = window.location.pathname;
      if (unasked?.path === path && Date.now() - unasked.at < 1_000) {
        // Its name was already read, unless the page is still loading.
        const { name, classId, className } = held.way.at(-1)!;
        const way = arrive(unasked.way, address(), "back", unasked.before);
        ways[path] = name ? [...way.slice(0, -1), { ...way.at(-1)!, name, classId, className }] : way;
        unasked = null;
        set({ way: ways[path] });
        keepWay();
      } else if (pathOf(held.way.at(-1)?.href ?? "") !== path) pressed = { how: "back", path: null, at: Date.now() };
    };
    const others = (e: StorageEvent) => {
      if (keepsRecent && e.key === RECENT + held.person) set({ recent: read<Recent[]>(browser, e.key) ?? [] });
    };
    const gone = () => {
      leaving();
      keepWay();
    };
    window.addEventListener("click", press, true);
    window.addEventListener("popstate", back);
    window.addEventListener("storage", others);
    window.addEventListener("pagehide", gone);
    return () => {
      window.removeEventListener("click", press, true);
      window.removeEventListener("popstate", back);
      window.removeEventListener("storage", others);
      window.removeEventListener("pagehide", gone);
    };
  }, [person, recent]);
  return null;
}

/** For a button that opens another page: what comes next counts as following a link. */
export function followLink() {
  leaving();
  pressed = { how: "link", path: null, at: Date.now() };
}

/** Work just taken back (Undo) leaves Recent, in every browser tab. */
export function forgetPages(gone: string[]) {
  if (!keepsRecent || !held.person || signedIn() !== held.person) return;
  const recent = withoutPages(read<Recent[]>(browser, RECENT + held.person) ?? held.recent, gone);
  set({ recent });
  write(browser, RECENT + held.person, recent);
}

/** The page someone came from, once it has said its name. */
function useCameFrom(): (Stop & { say: string }) | null {
  const { way } = useHeld();
  const path = usePathname();
  const here = way.at(-1);
  const from = way.at(-2);
  if (!here || !from?.name || pathOf(here.href) !== path) return null;
  // Before this page has named its class: the one in its address, or else the same one.
  const classId = here.name ? here.classId : (/^\/classes\/([^/]+)/.exec(path)?.[1] ?? from.classId);
  return { ...from, say: stopName(from, { classId }) };
}

/**
 * "← Needs attention": the one way back, above the page's name. The page
 * someone came from, where they were on it; for someone who came straight
 * here, `href`, the page this one belongs under. Without `href` (a class's own
 * tabs) it's only there when they came from somewhere.
 */
export function WayBack({ href, label, className = "", testId }: { href?: string; label?: React.ReactNode; className?: string; testId?: string }) {
  const from = useCameFrom();
  if (!from && !href) return null;
  return (
    <Link
      href={from ? from.href : href!}
      scroll={!from}
      data-way="same"
      data-testid={testId ?? "way-back"}
      className={`way-back print:hidden ${className}`}
      onClick={() => {
        if (from) goTo = { path: pathOf(from.href), y: from.y };
      }}
    >
      <span className="truncate">← {from ? from.say : label}</span>
    </Link>
  );
}

/** For a button that finishes and goes back: where `WayBack` goes, or else `href`. */
export function useGoBack(href: string): () => void {
  const router = useRouter();
  const from = useCameFrom();
  const to = from?.href ?? href;
  const y = from?.y ?? 0;
  return useCallback(() => {
    goTo = { path: pathOf(to), y };
    router.push(to, { scroll: y === 0 });
  }, [router, to, y]);
}

/** From a page that isn't under the tab its address says: work in no unit is on Materials. */
export function UnderTab({ tab: id }: { tab: string }) {
  const path = usePathname();
  useLayoutEffect(() => {
    if (held.under[path] !== id) set({ under: { ...held.under, [path]: id } });
  }, [path, id]);
  return null;
}
export const useUnder = (path: string): string | null => useHeld().under[path] ?? null;

export const useRecent = (): Recent[] => useHeld().recent;
/** The class the page on screen is in. */
export const useClassHere = (): string | null => useHeld().way.at(-1)?.classId ?? null;
