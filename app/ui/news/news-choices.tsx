"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { newsChanged } from "@/app/ui/news/use-news";
import type { NewsChoice, NewsKind } from "@/lib/news";
import { setNewsKind } from "@/lib/news-actions";

/** What the News list tells you about. Each one is saved as it's ticked. */
export function NewsChoices({ choices, off }: { choices: NewsChoice[]; off: NewsKind[] }) {
  const id = useId();
  const [isOff, setIsOff] = useState(() => new Set(off));
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [, start] = useTransition();
  const flip = (kind: NewsKind, to: boolean) =>
    setIsOff((s) => {
      const next = new Set(s);
      if (to) next.delete(kind);
      else next.add(kind);
      return next;
    });
  return (
    <>
      <section className="panel overflow-hidden" aria-label="Tell me about">
        <header className="bar px-4 py-2">
          <h2 className="text-lg font-bold">Tell me about</h2>
        </header>
        <ul className="divide-y divide-slate-200 text-sm">
          {choices.map(({ kind, label, help }) => (
            <li key={label}>
              <label className="flex items-start justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block font-semibold text-slate-900">{label}</span>
                  <span id={`${id}-${label}`} className="mt-0.5 block text-slate-600">
                    {help}
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="mt-0.5"
                  aria-label={label}
                  aria-describedby={`${id}-${label}`}
                  checked={kind === null || !isOff.has(kind)}
                  disabled={kind === null}
                  onChange={(e) => {
                    if (!kind) return;
                    const on = e.target.checked;
                    flip(kind, on);
                    setNote(null);
                    start(async () => {
                      const r = await setNewsKind(kind, on).catch(() => ({ error: "That didn’t save. Check your connection, then try again." }));
                      if (r.error) {
                        flip(kind, !on);
                        setNote({ text: r.error, bad: true });
                      } else {
                        setNote({ text: "Saved", bad: false });
                        newsChanged();
                      }
                    });
                  }}
                />
              </label>
            </li>
          ))}
        </ul>
      </section>
      <p role="status" className={`min-h-5 text-sm font-semibold ${note?.bad ? "text-red-800" : "text-slate-700"}`}>
        {note?.text}
      </p>
    </>
  );
}
