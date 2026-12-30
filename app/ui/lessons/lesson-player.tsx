"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createAttemptSync, type AttemptSync, type SyncStatus } from "@/app/ui/labs/shell/attempt-sync";
import { isSignedOut } from "@/app/ui/labs/shell/signed-out";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { SomeoneElse } from "@/app/ui/someone-else";
import { useWho } from "@/app/ui/use-who";
import { answerLesson, explainLesson, openLessonAttempt, openLessonToExplain, previewLessonFinal, type AnswerReply, type LessonError, type OpenLesson } from "@/lib/lesson-actions";
import type { LessonEvent, LessonFinal, LessonPlace } from "@/lib/lessons/attempt";
import { FINAL_COUNT } from "@/lib/lessons/types";
import { labPageHref, reportHref } from "@/lib/labs/registry";

/**
 * A lesson, full screen (docs/lessons-design.md). The lesson itself is plain
 * browser code (lib/lessons/play), in its own shadow root so its styles and
 * the site's never mix. This opens the student's attempt, keeps their place
 * with the save loop labs use, and passes each end question's answer to the
 * server, which checks it.
 */
export type LessonRun =
  /** A student's own: kept, and scored after the sixth question. */
  | { kind: "student"; me: string; assignment: string; startNew: boolean; fromEnd: boolean }
  /** Six answered, and only the explanation left to write. */
  | { kind: "explain"; attemptId: string }
  /** One skill again, from the score page. Nothing is kept; `practiced` lists the ones done before it. */
  | { kind: "practice"; skill: string; attemptId: string; practiced: string }
  /** A teacher trying it. Nothing is kept. */
  | { kind: "preview" };

type Host = {
  title: string;
  preview: boolean;
  practice: string | null;
  startAtEnd: boolean;
  place: LessonPlace | null;
  final: LessonFinal;
  put: (place: LessonPlace) => void;
  event: (type: string, detail: Record<string, unknown>) => void;
  answer: (number: number, value: Record<string, unknown>) => Promise<{ result: AnswerReply["result"]; final: LessonFinal } | null>;
  explain: (text: string, help: boolean) => Promise<boolean>;
  /** Six new ones in a preview: gives back whether they loaded. */
  again: () => Promise<boolean>;
  leave: () => void;
  done: (clean: boolean) => void;
};
type OpenedLesson = { note: (text: string) => void; stopWith: (title: string, text: string) => void; close: () => void };
type LessonModule = { css: string };
type Loaded = { lesson: LessonModule; openLesson: (into: ShadowRoot, lesson: LessonModule, host: Host) => OpenedLesson };

const LOAD: Record<string, () => Promise<Loaded>> = {
  "lesson-mole-ratios": async () => {
    const [{ lesson }, { openLesson }] = await Promise.all([import("@/lib/lessons/play/mole-ratios"), import("@/lib/lessons/play/shell")]);
    return { lesson, openLesson } as unknown as Loaded;
  },
  "lesson-balancing-equations": async () => {
    const [{ lesson }, { openLesson }] = await Promise.all([import("@/lib/lessons/play/balancing"), import("@/lib/lessons/play/shell")]);
    return { lesson, openLesson } as unknown as Loaded;
  },
};

// Only when it's needed: it brings the sign-in code with it.
const SignInAgain = dynamic(() => import("@/app/ui/sign-in-again").then((m) => m.SignInAgain), { ssr: false });

/** Leaving waits this long for the last save, then asks. */
const LEAVE_WAIT_MS = 4_000;

const NO_QUESTIONS: LessonFinal = { answered: [], next: null, why: null };
/** Saved at once, not within ten seconds. */
const AT_ONCE = new Set(["part_started"]);

const STOPPED: Partial<Record<SyncStatus, [string, string]>> = {
  elsewhere: ["This lesson is open in another tab", "Your work is saved there. Go to that tab to keep going, or leave this one and open the lesson again."],
  ended: ["This lesson has ended", "Your work so far is saved."],
};

export function LessonPlayer({ lessonId, title, run }: { lessonId: string; title: string; run: LessonRun }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // Refused by the check of who is signed in.
  const [notMine, setNotMine] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Their sign-in ended: the sign-in box, once each time.
  const [signIn, setSignIn] = useState(false);
  const who = useWho(run.kind === "student" || run.kind === "explain");
  // Something waiting for the sign-in box: true once they're in, false if they close it.
  const signedIn = useRef<((yes: boolean) => void) | null>(null);
  // Leaving with work that hasn't saved: asked first.
  const [unsaved, setUnsaved] = useState(false);
  const acts = useRef<{ save: () => void; back: () => void }>({ save: () => {}, back: () => {} });
  // The page's own details never change while it's open; a lesson started twice would lose their place.
  const [setup] = useState({ lessonId, title, run });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    let lesson: OpenedLesson | null = null;
    let sync: AttemptSync | null = null;
    let place: LessonPlace | null = null;
    let events: LessonEvent[] = [];
    let handingIn = false;
    let going = false;
    // Handed in, or told to leave anyway: nothing left to ask about.
    let settled = false;
    const atRisk = () => !settled && (sync?.status === "retrying" || sync?.status === "signed-out");
    const { run } = setup;

    const back = () => {
      if (window.history.length > 1) router.back();
      else router.push(labPageHref(setup.lessonId, run.kind === "student" ? run.assignment : null));
    };
    acts.current = {
      save: () => void sync?.saveNow(),
      back: () => {
        settled = true;
        back();
      },
    };

    const open = async () => {
      const [loaded, start] = await Promise.all([LOAD[setup.lessonId]?.(), begin()]);
      if (gone) return;
      // Already explained, from an address opened again: there's nothing left but how they did.
      if (run.kind === "explain" && start && "error" in start && start.error === "ended") return router.replace(reportHref(setup.lessonId, run.attemptId));
      if (start && "error" in start && start.error === "someone_else") return setNotMine(true);
      if (!loaded || !start || "error" in start) return setFailed(true);

      const saved = "attemptId" in start ? start : null;
      if (saved && run.kind === "student") {
        // Opening this address again must resume, not start over once more.
        if (run.startNew) window.history.replaceState(null, "", withoutNew());
        attemptId = saved.attemptId;
        let seq = saved.lastEventSeq;
        place = saved.place;
        sync = createAttemptSync({
          attemptId: saved.attemptId,
          revision: saved.revision,
          lastSeq: saved.lastEventSeq,
          read: () => ({ events, trials: [], answers: {}, resume: place ?? {} }),
          onStatus: (status) => {
            const stop = STOPPED[status];
            // A save that met the sixth answer: this page ended the lesson, and still has the explanation to ask for.
            if (status === "ended" && handingIn) return;
            if (stop) lesson?.stopWith(...stop);
            else lesson?.note(status === "retrying" ? "Not saved yet. Trying again." : status === "signed-out" ? "Not saved: you’ve been signed out." : "");
            setSignIn(status === "signed-out");
            if (status === "saved") setUnsaved(false);
          },
        });
        host.event = (type, detail) => {
          events = [...events.slice(-400), { seq: ++seq, at: new Date().toISOString(), type, detail }];
          if (AT_ONCE.has(type)) void sync?.saveNow();
          else sync?.changed();
        };
      }
      host.final = start.final;
      host.place = place;

      const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = loaded.lesson.css;
      root.replaceChildren(style);
      lesson = loaded.openLesson(root, loaded.lesson, host);
      if (run.kind === "preview") lesson.note("Preview");
      if (run.kind === "practice") lesson.note("Practice");
    };

    const preview = { draw: Math.floor(Math.random() * 1000), answers: [] as Record<string, unknown>[] };

    /** What the lesson opens with: the student's attempt, or, in a preview, the first question. */
    const begin = async (): Promise<OpenLesson | { final: LessonFinal } | LessonError | null> => {
      try {
        if (run.kind === "student") return await openLessonAttempt(setup.lessonId, run.assignment, run.startNew, run.me);
        if (run.kind === "explain") return await openLessonToExplain(setup.lessonId, run.attemptId);
        if (run.kind === "preview") return await previewLessonFinal(setup.lessonId, preview.draw, []);
        return { final: NO_QUESTIONS };
      } catch {
        return null;
      }
    };

    let attemptId = run.kind === "explain" ? run.attemptId : "";

    /** An answer didn't go through. A save finds out if it's their sign-in, and then asks for it. */
    const unanswered = () => {
      if (sync?.status === "signed-out") setSignIn(true);
      else void sync?.saveNow();
      return null;
    };

    const host: Host = {
      title: setup.title,
      preview: run.kind === "preview",
      practice: run.kind === "practice" ? run.skill : null,
      startAtEnd: run.kind === "explain" || (run.kind === "student" && run.fromEnd),
      place: null,
      final: NO_QUESTIONS,
      put: (next) => {
        place = next;
        sync?.changed();
      },
      event: () => {},
      answer: async (number, value) => {
        try {
          if (run.kind === "preview") {
            const r = await previewLessonFinal(setup.lessonId, preview.draw, [...preview.answers, value]);
            if ("error" in r || !r.result) return null;
            preview.answers.push(value);
            return { result: r.result, final: r.final };
          }
          if (number === FINAL_COUNT) {
            // The sixth hands it in, and nothing can be saved after that: save what's waiting first.
            handingIn = true;
            await sync?.saveOnLeave();
            await sync?.settle();
          }
          const r = await answerLesson(setup.lessonId, attemptId, number, value);
          if ("error" in r) return unanswered();
          if (!r.final.next) {
            // Handed in: from here there's no place to save.
            sync?.stop();
            settled = true;
            // Reloading now comes back to the explanation, not to a new lesson.
            window.history.replaceState(null, "", `${window.location.pathname}?mode=guided&attempt=${attemptId}`);
          }
          return r;
        } catch {
          return unanswered();
        }
      },
      explain: async (text, help) => {
        if (run.kind === "preview") return true;
        const send = async () => {
          const r = await explainLesson(setup.lessonId, attemptId, text, help).catch(() => null);
          return Boolean(r && "ok" in r);
        };
        if (await send()) return true;
        if (!(await isSignedOut()) || gone) return false;
        // Sent again once they're in.
        const yes = await new Promise<boolean>((done) => {
          signedIn.current = done;
          setSignIn(true);
        });
        return yes && send();
      },
      again: async () => {
        preview.draw++;
        preview.answers = [];
        const r = await previewLessonFinal(setup.lessonId, preview.draw, []).catch(() => null);
        if (!r || "error" in r) return false;
        host.final = r.final;
        return true;
      },
      leave: () => {
        if (!sync || settled) return back();
        if (going) return;
        going = true;
        const saving = sync;
        void Promise.race([saving.saveOnLeave().then(() => saving.settle()), new Promise((r) => setTimeout(r, LEAVE_WAIT_MS))]).then(() => {
          going = false;
          if (gone) return;
          // Signed out: the sign-in box first, and this question if they close it.
          if (saving.status === "signed-out") setSignIn(true);
          if (saving.status === "saving" || atRisk()) setUnsaved(true);
          else back();
        });
      },
      done: (clean) => {
        if (run.kind === "practice") {
          const practiced = [...new Set([...run.practiced.split(","), clean ? run.skill : ""])].filter(Boolean).join(",");
          router.replace(reportHref(setup.lessonId, run.attemptId) + (practiced && `?practiced=${encodeURIComponent(practiced)}`));
        } else if (run.kind !== "preview") router.replace(reportHref(setup.lessonId, attemptId));
        else back();
      },
    };

    const away = () => {
      if (document.visibilityState === "hidden") void sync?.saveOnLeave();
    };
    const leaving = () => void sync?.saveOnLeave();
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", leaving);
    // Closed, reloaded or Back with work that hasn't saved: the browser asks first.
    const closing = (e: BeforeUnloadEvent) => {
      if (atRisk()) e.preventDefault();
    };
    window.addEventListener("beforeunload", closing);
    void open();
    return () => {
      gone = true;
      void sync?.saveOnLeave().then(() => sync?.stop());
      lesson?.close();
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("beforeunload", closing);
    };
  }, [setup, router, attempt]);

  return (
    <div className="min-h-0 flex-1">
      <div ref={box} data-testid="lesson-player" />
      {unsaved && !signIn && (
        <PopUp
          title="Leave the lesson?"
          size="question"
          role="alertdialog"
          testId="lesson-unsaved"
          onClose={() => setUnsaved(false)}
          strip={
            <>
              <button type="button" onClick={() => acts.current.back()} className={secondaryButtonClass}>
                Leave anyway
              </button>
              <button type="button" onClick={() => setUnsaved(false)} className={primaryButtonClass}>
                Stay
              </button>
            </>
          }
        >
          <p>Your latest work isn’t saved yet. Stay until the note at the top goes away. If you leave now, you could lose it.</p>
        </PopUp>
      )}
      {signIn && (
        <SignInAgain
          who={who}
          work="lesson"
          clock={false}
          onSignedIn={() => {
            setSignIn(false);
            setUnsaved(false);
            acts.current.save();
            signedIn.current?.(true);
            signedIn.current = null;
          }}
          onClose={() => {
            setSignIn(false);
            signedIn.current?.(false);
            signedIn.current = null;
          }}
        />
      )}
      {notMine && run.kind === "student" && (
        <div className="mx-auto mt-16 max-w-lg">
          <SomeoneElse
            so="this lesson didn’t open"
            then="press Try again"
            mine="lesson"
            own={labPageHref(lessonId, run.assignment)}
            onTryAgain={() => {
              setNotMine(false);
              setAttempt((n) => n + 1);
            }}
          />
        </div>
      )}
      {failed && (
        <div className="mx-auto mt-16 max-w-md text-center">
          <h1 className="page-title">This lesson didn’t open</h1>
          <p className="mt-3 text-slate-700">Check your connection and try again. Any work you did before is saved.</p>
          <button
            type="button"
            className={`${secondaryButtonClass} mt-5`}
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

/** This address without the parts that start over. */
function withoutNew() {
  const url = new URL(window.location.href);
  url.searchParams.delete("new");
  url.searchParams.delete("from");
  return `${url.pathname}${url.search}`;
}
