"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { useInBrowser } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import { FIRST_FILE_TYPES, fileTypesText, type FileType } from "@/lib/hand-in/settings";
import { changeLine, textChange, type ChangeLine } from "@/lib/open-work";
import { SUBMIT_WORDS, takesFiles, type SubmitChoice } from "@/lib/submit-by";
import { createClient } from "@/lib/supabase/client";

// A teacher pressed Save changes on something a student has open
// (docs/ux-principles.md §5): a hand-in they're partway through, or a reading.
// The page looks when the student comes back to it, and every few minutes.

const LOOK_EVERY = 3 * 60_000;
type Reading = "resource" | "syllabus" | "handin";

/** Whether the server has a newer one than `version`, the one on the page. */
function useNewer(kind: Reading, id: string, version: string | null) {
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (!version) return;
    let last = 0;
    const look = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 2_000) return;
      last = Date.now();
      // No answer: it looks again later.
      const { data } = await createClient().rpc("reading_version", { p_kind: kind, p_id: id });
      if (typeof data === "string") setFound(data);
    };
    const run = () => void look().catch(() => {});
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", run);
    const timer = setInterval(run, LOOK_EVERY);
    return () => {
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", run);
      clearInterval(timer);
    };
  }, [kind, id, version]);
  return found !== null && found !== version;
}

/** A reading keeps what the student is on until they switch. */
export function ReadingUpdated({ kind, id, version }: { kind: "resource" | "syllabus"; id: string; version: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!useNewer(kind, id, version)) return null;
  return (
    <Updated title={`Your teacher updated this ${kind === "syllabus" ? "syllabus" : "reading"}`} text="Keep reading, and switch when you’re ready." sticky>
      <button type="button" className="btn btn-main" disabled={pending} aria-busy={pending} onClick={() => start(() => router.refresh())} data-testid="show-new-version">
        Show the new version
      </button>
    </Updated>
  );
}

type HandInParts = { html: string; points: number; rubric: { title: string; points: number }[]; /** Missing in what was seen before file types could be chosen. */ fileTypes?: FileType[]; /** Missing in what was seen before it could be on paper. */ submitBy?: SubmitChoice; submitNote?: string };

/**
 * A hand-in the student is partway through: the page takes the new
 * instructions by itself (their pages are saved apart from it), and says what
 * changed since this student last had it open in this browser.
 */
export function HandInUpdated({ id, studentId, version, parts, photos }: { id: string; studentId: string; version: string | null; parts: HandInParts; photos: number }) {
  const router = useRouter();
  const key = `hand-in-seen:${studentId}:${id}`;
  const newer = useNewer("handin", id, version);
  const asked = useRef(false);
  useEffect(() => {
    if (newer && !asked.current) router.refresh();
    asked.current = newer;
  }, [newer, router]);

  const inBrowser = useInBrowser();
  const now = JSON.stringify(parts);
  const [gotIt, setGotIt] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const seen = useMemo(() => (inBrowser ? readSeen(key) : null), [inBrowser, key]);
  const before = gotIt ?? seen;
  const lines = useMemo(() => (before ? partsChanged(before, now) : []), [before, now]);
  useEffect(() => {
    // The first time here: this is what they've seen.
    if (inBrowser && !readSeen(key)) writeSeen(key, now);
  }, [inBrowser, key, now]);
  // Opened for the first time just now, then changed while it's open.
  const [first] = useState(now);
  const shown = lines.length > 0 ? lines : before ? [] : partsChanged(first, now);
  if (!inBrowser || shown.length === 0) return null;
  const done = () => {
    writeSeen(key, now);
    setGotIt(now);
    setOpen(false);
  };
  const what = [...new Set(shown.map((l) => l.label.toLowerCase()))];
  const still = photos === 0 ? "" : photos === 1 ? " Your page is still here." : ` Your ${photos} pages are still here.`;
  return (
    <Updated title="Your teacher updated this" text={`The ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what[0]} changed.${still}`}>
      <button type="button" className="btn btn-plain" onClick={() => setOpen(true)} data-testid="see-what-changed">
        See what changed
      </button>
      <button type="button" className="btn btn-main" onClick={done} data-testid="update-got-it">
        Got it
      </button>
      {open && (
        <PopUp
          title="What changed"
          testId="what-changed"
          onClose={() => setOpen(false)}
          strip={
            <button type="button" className="btn btn-main" onClick={done}>
              Got it
            </button>
          }
        >
          <ul className="change-list">
            {shown.map((line) => (
              <li key={line.label}>
                <strong>{line.label}</strong>
                {line.was !== undefined && (
                  <span>
                    Was: <s>{line.was}</s>
                  </span>
                )}
                <span>
                  {line.was === undefined ? "New" : "Now"}: {line.now}
                </span>
              </li>
            ))}
          </ul>
        </PopUp>
      )}
    </Updated>
  );
}

function partsChanged(wasJson: string, nowJson: string): ChangeLine[] {
  if (wasJson === nowJson) return [];
  try {
    const was = JSON.parse(wasJson) as HandInParts;
    const now = JSON.parse(nowJson) as HandInParts;
    const types = (p: HandInParts) => fileTypesText(p.fileTypes ?? FIRST_FILE_TYPES);
    const how = (p: HandInParts) => SUBMIT_WORDS[p.submitBy ?? "online"];
    const files = takesFiles(was.submitBy) && takesFiles(now.submitBy);
    const rows = (p: HandInParts) => p.rubric.map((r) => `${r.title}, ${r.points}`).join("; ");
    return [
      ...textChange("Instructions", was.html, now.html),
      ...(was.points !== now.points ? [changeLine("Points", String(was.points), String(now.points))] : []),
      ...(how(was) !== how(now) ? [changeLine("Way to submit it", how(was), how(now))] : []),
      ...((was.submitNote ?? "") !== (now.submitNote ?? "") ? [changeLine("Place for the paper", was.submitNote || "Not said", now.submitNote || "Not said")] : []),
      ...(files && types(was) !== types(now) ? [changeLine("File types", types(was), types(now))] : []),
      ...(rows(was) !== rows(now) ? [changeLine("Scoring", rows(was), rows(now))] : []),
    ];
  } catch {
    return [];
  }
}

function readSeen(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeSeen(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A browser that keeps nothing: it only notices changes while the page is open.
  }
}

function Updated({ title, text, sticky = false, children }: { title: string; text: string; sticky?: boolean; children: React.ReactNode }) {
  return (
    <div className="work-updated print:hidden" data-sticky={sticky || undefined} role="status" data-testid="work-updated">
      <svg width="24" height="24" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <circle cx="8" cy="8" r="6.3" />
        <path d="M8 7.3v3.6M8 4.9v.1" />
      </svg>
      <div className="work-updated-words">
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      <div className="flex flex-wrap gap-2.5">{children}</div>
    </div>
  );
}
