"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { HomePanel, RowList, rowLink } from "@/app/ui/home/panels";
import { postedText } from "@/app/ui/home/times";
import { MessageStudents } from "@/app/ui/message-students";
import { useToast } from "@/app/ui/toast";
import { useNow } from "@/app/ui/use-now";
import { andList, postClasses, postState, type TeacherPost } from "@/lib/class-news";
import { setShowSeen, stopClassPost, whoHasntSeen, type UnseenPeriod } from "@/lib/class-news-actions";
import { periodNames } from "@/lib/class-overview";
import { editClassNewsPath } from "@/lib/paths";

// The teacher's own class news (docs/home-news-design.md §4).

export function SeenSwitch({ on }: { on: boolean }) {
  const id = useId();
  const [shown, setShown] = useState(on);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-lg border border-itemline px-4 py-3 text-sm">
      <div>
        <label htmlFor={id} className="font-semibold text-slate-900">
          Show who has seen each post
        </label>
        <p className="text-slate-600">Only you see this. Seen means they opened or dismissed it.</p>
        {error && (
          <p role="alert" className="font-semibold text-red-800">
            {error}
          </p>
        )}
      </div>
      <span className="flex items-center gap-2">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={shown}
          disabled={pending}
          onChange={() => {
            const next = !shown;
            setShown(next);
            setError(null);
            start(async () => {
              const r = await setShowSeen(next).catch(() => ({ error: "That didn’t save. Check your connection, then try again." }));
              if (r.error) {
                setShown(!next);
                setError(r.error);
              }
            });
          }}
        />
        <span className="w-6">{shown ? "On" : "Off"}</span>
      </span>
    </div>
  );
}

/** Showing now, scheduled and drafts, earlier. `oneClass`: its name isn't repeated on each row. */
export function TeacherPosts({ posts, showSeen, teacherEmail, oneClass }: { posts: TeacherPost[]; showSeen: boolean; teacherEmail: string | null; oneClass: boolean }) {
  const now = useNow();
  const at = now?.getTime() ?? 0;
  const of = (...states: string[]) => posts.filter((p) => states.includes(postState(p, at)));
  if (!now) return <div className="panel h-48" aria-busy="true" />;
  const groups: [string, TeacherPost[], string][] = [
    ["Showing now", of("showing"), "posts-showing"],
    ["Scheduled and drafts", of("scheduled", "draft"), "posts-waiting"],
    ["Earlier", of("earlier"), "posts-earlier"],
  ];
  return groups.map(
    ([title, some, testId]) =>
      some.length > 0 && (
        <HomePanel key={title} title={title} testId={testId}>
          <RowList>
            {some.map((p) => (
              <PostRow key={p.id} post={p} now={now} showSeen={showSeen} teacherEmail={teacherEmail} oneClass={oneClass} />
            ))}
          </RowList>
        </HomePanel>
      ),
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

function PostRow({ post: p, now, showSeen, teacherEmail, oneClass }: { post: TeacherPost; now: Date; showSeen: boolean; teacherEmail: string | null; oneClass: boolean }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const state = postState(p, now.getTime());
  const title = p.title || "No title yet";
  const where = p.periods.length === 0 ? "No open periods" : `${oneClass ? "" : `${andList(postClasses(p.periods))}, `}${periodNames(p.periods.map((x) => x.period))}`;
  const until = p.endsAt ? `shows until ${day(p.endsAt)}` : "shows until the end of the unit";
  const stop = (off: boolean) =>
    start(async () => {
      const r = await stopClassPost(p.id, off).catch(() => ({ error: "That didn’t go through. Check your connection, then try again." }));
      toast(r.error ? { message: r.error } : { message: off ? "Stopped showing. It’s still in All class news." : "Showing on Home again.", undo: () => stopClassPost(p.id, !off) });
    });
  const seen = showSeen && p.seen !== null && p.students !== null;
  return (
    <li className="px-4 py-3" data-testid="class-post">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <Link href={editClassNewsPath(p.id)} className={rowLink}>
            {title}
          </Link>
          <p className="mt-0.5 text-slate-600">
            {where}
            {(state === "showing" || state === "earlier") && ` · posted ${postedText(p.appearsAt!, now)}`}
            {state === "showing" && ` · ${until}`}
            {p.stoppedAt && ` · you stopped it ${postedText(p.stoppedAt, now)}`}
          </p>
        </div>
        {state === "draft" && <p className="text-slate-600">Draft</p>}
        {state === "scheduled" && (
          <p className="text-slate-900">
            Appears{" "}
            <strong>
              {day(p.appearsAt!)}, {new Date(p.appearsAt!).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
            </strong>
          </p>
        )}
        {seen && (
          <p className="text-slate-900" data-testid="post-seen">
            <strong>
              {p.seen} of {p.students}
            </strong>{" "}
            have seen it
          </p>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {seen && p.seen! < p.students! && (
          <button type="button" className="btn btn-small btn-plain" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide who hasn’t seen it" : "Who hasn’t seen it"}
          </button>
        )}
        <Link href={editClassNewsPath(p.id)} className="btn btn-small btn-plain" aria-label={`Edit ${title}`}>
          Edit
        </Link>
        {state === "showing" && (
          <button type="button" className="btn btn-small btn-plain" disabled={pending} aria-busy={pending} onClick={() => stop(true)} aria-label={`Stop showing ${title}`}>
            Stop showing
          </button>
        )}
        {state === "earlier" && p.stoppedAt && (p.endsAt === null || Date.parse(p.endsAt) > now.getTime()) && (
          <button type="button" className="btn btn-small btn-plain" disabled={pending} aria-busy={pending} onClick={() => stop(false)} aria-label={`Show ${title} again`}>
            Show again
          </button>
        )}
      </div>
      {seen && open && <Unseen key={p.seen} id={p.id} title={title} teacherEmail={teacherEmail} oneClass={oneClass} />}
    </li>
  );
}

function Unseen({ id, title, teacherEmail, oneClass }: { id: string; title: string; teacherEmail: string | null; oneClass: boolean }) {
  const [periods, setPeriods] = useState<UnseenPeriod[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  if (!asked) {
    setAsked(true);
    whoHasntSeen(id).then(
      (r) => (r.periods ? setPeriods(r.periods) : setError(r.error ?? "Couldn’t load the names. Close this and try again.")),
      () => setError("Couldn’t load the names. Check your connection, then close this and try again."),
    );
  }
  const students = (periods ?? []).flatMap((p) => p.students);
  return (
    <div className="mt-3 rounded-lg border border-itemline bg-slate-50 px-4 py-3" data-testid="post-unseen">
      {error ? (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      ) : !periods ? (
        <p role="status">Loading the names…</p>
      ) : (
        <>
          <dl className="space-y-2">
            {periods.map((p) => (
              <div key={p.classId} className="grid gap-x-4 sm:grid-cols-[10rem_1fr]">
                <dt className="font-semibold text-slate-900">
                  {!oneClass && <span className="block font-normal text-slate-600">{p.course}</span>}
                  {p.period} <span className="font-normal text-slate-600">({p.students.length} not yet)</span>
                </dt>
                <dd className="text-slate-900">{p.students.map((s) => s.name).join(", ")}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3">
            <MessageStudents students={students} subject={title} teacherEmail={teacherEmail} testId="message-unseen" />
          </div>
        </>
      )}
    </div>
  );
}
