"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { ZONE_COOKIE } from "@/lib/news";
import type { News } from "@/lib/news-data";

// The News list, shared by the menu's button and the phone bar's bell. It's
// read after the page is there, so no page waits for it, and again at most
// every five minutes: on going to another page, or coming back to the tab.
// The first read waits a moment, so the page's own reads go first. Home reads
// the same things as the list, so it hands the list over (news-from-page.tsx).

const EVERY = 300_000;
const AFTER_THE_PAGE = 1_500;
/** Home's list is waited for this long, then read as on any page. */
const AFTER_HOME = 15_000;

type State = { news: News | null; failed: boolean };
let state: State = { news: null, failed: false };
const EMPTY = state;
let readAt = 0;
let reading: Promise<void> | null = null;
let again = false;
let soon: ReturnType<typeof setTimeout> | null = null;
/** The page is bringing the list. */
let coming = false;
const listeners = new Set<() => void>();

const set = (next: State) => {
  state = next;
  listeners.forEach((f) => f());
};

function read(): Promise<void> {
  if (reading) {
    // Something changed while it was being read.
    again = true;
    return reading;
  }
  readAt = Date.now();
  const zone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
  document.cookie = `${ZONE_COOKIE}=${zone}; path=/; max-age=31536000; samesite=lax`;
  // Signed out everywhere, the server sends it to the address that ends the sign-in. Only the page goes there: it says why.
  reading = fetch(`/api/news?tz=${zone}`, { redirect: "manual" })
    .then(async (r) => {
      if (!r.ok) throw new Error("news");
      const news = (await r.json()) as News;
      if (!again) set({ news, failed: false });
    })
    .catch(() => set({ ...state, failed: true }))
    .finally(() => {
      reading = null;
      if (again) {
        again = false;
        void read();
      }
    });
  return reading;
}

const readIfOld = () => {
  if (document.visibilityState !== "visible" || Date.now() - readAt <= EVERY) return;
  if (readAt > 0) void read();
  else readSoon(coming ? AFTER_HOME : AFTER_THE_PAGE);
};

/** The first read after opening the site. */
function readSoon(ms: number) {
  if (soon) clearTimeout(soon);
  soon = setTimeout(() => {
    soon = null;
    if (readAt === 0 && document.visibilityState === "visible") void read();
  }, ms);
}

/** The page was opened with the list; null: it couldn't be read. Only the first list of a visit comes this way. */
export function newsFromPage(news: Promise<News | null>) {
  if (readAt > 0 || coming) return;
  coming = true;
  readSoon(AFTER_HOME);
  // React's own promise from the server can't be chained; a real one can.
  Promise.resolve(news)
    .catch(() => null)
    .then((n) => {
      coming = false;
      if (readAt > 0) return;
      if (!n) return readIfOld();
      if (soon) clearTimeout(soon);
      soon = null;
      readAt = Date.now();
      set({ news: n, failed: false });
    });
}

/** Something the list shows was read or dismissed elsewhere on the page. */
export function newsChanged() {
  if (listeners.size > 0) void read();
}

const send = (body: object) =>
  fetch("/api/news", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => {
    if (!r.ok) throw new Error("news");
  });

/** Opened: it's read, here at once and for good. */
export function openNews(key: string) {
  if (!state.news) return;
  set({ ...state, news: { ...state.news, items: state.news.items.map((i) => (i.key === key ? { ...i, isNew: false } : i)) } });
  send({ open: key }).catch(() => {});
}

export async function readAllNews(): Promise<boolean> {
  try {
    await send({ all: true });
  } catch {
    return false;
  }
  if (state.news) set({ ...state, news: { ...state.news, items: state.news.items.map((i) => ({ ...i, isNew: false })) } });
  return true;
}

export function useNews(): State {
  const pathname = usePathname();
  useEffect(() => {
    readIfOld();
  }, [pathname]);
  useEffect(() => {
    document.addEventListener("visibilitychange", readIfOld);
    return () => document.removeEventListener("visibilitychange", readIfOld);
  }, []);
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    () => state,
    () => EMPTY,
  );
}
