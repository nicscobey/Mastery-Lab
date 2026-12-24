"use client";

import { VIEW_CHANNEL } from "@/lib/student-view";

// What student view's button, bar and other tabs share in the browser.

/** This page asked for the change itself and is about to load another: it needs no "You're in student view". */
let leaving = false;
export const isLeaving = () => leaving;
export const setLeaving = (on: boolean) => {
  leaving = on;
};

/** Asks app/api/student-view. `trouble` is what to say when there's no answer. */
export async function askStudentView<T extends object>(body: Record<string, unknown>, trouble: string): Promise<T | { error: string }> {
  try {
    const res = await fetch("/api/student-view", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = (await res.json()) as T | { error: string } | null;
    return answer && typeof answer === "object" ? answer : { error: trouble };
  } catch {
    return { error: trouble };
  }
}

const SAY = "stemwise-student-view-say";

/** Loads a page, tells the other tabs, and leaves words for the new page to say. */
export function goTo(path: string, say: string) {
  // This page is over: the words are the next one's, even if it's slow to go.
  leaving = true;
  try {
    sessionStorage.setItem(SAY, say);
  } catch {
    // Storage is off: the page still changes.
  }
  try {
    const channel = new BroadcastChannel(VIEW_CHANNEL);
    channel.postMessage("changed");
    channel.close();
  } catch {
    // The other tabs notice when they're next looked at.
  }
  window.location.assign(path);
}

export function takeWords(): string | null {
  try {
    const words = sessionStorage.getItem(SAY);
    sessionStorage.removeItem(SAY);
    return words;
  } catch {
    return null;
  }
}
