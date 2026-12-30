"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { PaperPages } from "@/app/ui/paper-pages";

// A handout or an answer key for whoever reads it: the page itself. On a
// phone its words are first as big as the rest of the site's, to read and type
// on, with the page itself one press away.

const PHONE = "(max-width: 639px)";
const watch = (on: () => void) => {
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", on);
  return () => m.removeEventListener("change", on);
};
const isPhone = () => window.matchMedia(PHONE).matches;

/** `big`: what the big words are for, such as "Fill it in". */
export function HandoutToRead({ big, children }: { big: string; children: ReactNode }) {
  const phone = useSyncExternalStore(watch, isPhone, () => false);
  const [asPage, setAsPage] = useState(false);
  const flat = phone && !asPage;
  return (
    <div className="max-w-[816px]" data-testid="handout-to-read">
      <div role="group" aria-label="Show it as" className="segments mb-3 sm:hidden">
        {[big, "See the page"].map((label, i) => (
          <button key={label} type="button" className="segment" aria-pressed={asPage === (i === 1)} onClick={() => setAsPage(i === 1)}>
            {label}
          </button>
        ))}
      </div>
      <PaperPages flat={flat}>{children}</PaperPages>
    </div>
  );
}
