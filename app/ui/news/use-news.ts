"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import type { News } from "@/lib/news-data";

// The News list, shared by the menu's button and the phone bar's bell. It's
// read after the page is there, so no page waits for it, and again at most
// every two minutes: on going to another page, or coming back to the tab.

const EVERY = 120_000;

type State = { news: News | null; failed: boolean };
let state: State = { news: null, failed: false };
const EMPTY = state;
let readAt = 0;
let reading: Promise<void> | null = null;
let again = false;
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
  reading = fetch(`/api/news?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`)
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
  if (document.visibilityState === "visible" && Date.now() - readAt > EVERY) void read();
};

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
