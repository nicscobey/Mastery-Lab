"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { NavyTag } from "@/app/ui/home/panels";
import { postedText } from "@/app/ui/home/times";
import { isoToLocalInput, localInputToIso, useInBrowser } from "@/app/ui/local-time";
import { RichContent } from "@/app/ui/rich-content";
import { useLeaving } from "@/app/ui/save-changes";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import { useNow } from "@/app/ui/use-now";
import { SHOWS_FOR, TITLE_MOST, andList, type ShowsFor, type TeacherPost } from "@/lib/class-news";
import { deleteClassPost, saveClassPost } from "@/lib/class-news-actions";
import { periodNames } from "@/lib/class-overview";
import { classNewsPath, editClassNewsPath } from "@/lib/paths";
import type { FileMap } from "@/lib/rich-render";

// Writing class news (docs/home-news-design.md §4): the message, who sees it,
// when it appears and when it leaves Home. Nothing is saved until a button
// says so: students see a post the moment it's posted.

export type PeriodChoice = { classId: string; courseId: string; course: string; period: string; students: number };

const day = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const dayTime = (d: Date) => `${day(d)}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;

type Props = {
  /** Null: a new one. */
  post: TeacherPost | null;
  periods: PeriodChoice[];
  /** The periods ticked to start with. */
  chosen: string[];
  teacher: string;
  files: FileMap;
};

/**
 * Next.js keeps a page you left, to show it at once if you come back. This one
 * starts over instead: a finished post, or one left half-written, isn't what
 * "Post class news" is for the next time.
 */
export function PostForm(props: Props) {
  const [visit, setVisit] = useState(0);
  useEffect(() => () => setVisit((v) => v + 1), []);
  return <Form key={visit} {...props} />;
}

function Form({ post, periods, chosen, teacher, files }: Props) {
  const router = useRouter();
  const id = useId();
  const now = useNow();
  // Off until the page is ready: anything typed before that would vanish.
  const ready = useInBrowser();
  const [postId, setPostId] = useState(post?.id ?? null);
  // A post that has appeared keeps its time; the others can be set again.
  const [live, setLive] = useState(post?.appearsAt ? !isAhead(post.appearsAt) : false);
  const [title, setTitle] = useState(post?.title ?? "");
  const [html, setHtml] = useState(post?.html ?? "");
  const [startHtml, setStartHtml] = useState(html);
  const [who, setWho] = useState(() => new Set(chosen));
  const [later, setLater] = useState(Boolean(post?.appearsAt) && !live);
  // The browser's own time zone, so it's filled in once the page is there.
  const [typedAt, setTypedAt] = useState<string | null>(null);
  const at = typedAt ?? (now ? (post?.appearsAt ? isoToLocalInput(post.appearsAt) : tomorrowMorning(now)) : "");
  const [showsFor, setShowsFor] = useState<ShowsFor>(post?.showsFor ?? "7");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ title: string; more: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  // Sent without an answer: any of these may be posted.
  const unanswered = useRef<{ title: string; html: string; classIds: string[]; at: number }[]>([]);
  const uploads = useFileUploads(files);
  const doneTitle = useRef<HTMLHeadingElement>(null);
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    setDirty(true);
    setError(null);
    set(v);
  };

  const ask = useCallback(() => askConfirm({ message: "Leave without posting? What you wrote here isn’t saved.", action: "Leave", stay: "Keep writing" }), []);
  useLeaving(dirty && !done, ask);
  useEffect(() => {
    if (done) doneTitle.current?.focus();
  }, [done]);

  const picked = periods.filter((p) => who.has(p.classId));
  const students = picked.reduce((n, p) => n + p.students, 0);
  const many = `${students} ${students === 1 ? "student" : "students"}`;
  const courses = [...new Map(periods.map((p) => [p.courseId, p.course]))];
  const pickedCourses = [...new Set(picked.map((p) => p.course))];
  const need = picked.length === 0 ? "Choose at least one period." : title.trim() === "" ? "Add a title." : null;
  const appears = later && at ? new Date(at) : null;

  const save = (when: "draft" | "now" | "later" | "keep") => {
    setError(null);
    if (picked.length === 0 || (when !== "draft" && need)) return setError(need);
    if (when === "later" && (!appears || Number.isNaN(appears.getTime()))) return setError("Choose the day and time it appears.");
    if (uploads.uploading.length > 0) return setError("Wait for the file to finish uploading.");
    start(async () => {
      const classIds = picked.map((p) => p.classId);
      const started = Date.now();
      const r = await saveClassPost({ id: postId, title, html, classIds, when, appearsAt: when === "later" ? localInputToIso(at) : null, showsFor, sentBefore: unanswered.current.map(({ at: sentAt, ...sent }) => ({ ...sent, ago: started - sentAt })) }).catch(() => {
        unanswered.current = [...unanswered.current.slice(-4), { title, html, classIds, at: started }];
        return { id: undefined, error: "That didn’t go through. Check your connection, then try again." };
      });
      if (r.error !== undefined || !r.id) return setError(r.error ?? "That didn’t go through. Try again.");
      unanswered.current = [];
      setPostId(r.id);
      setDirty(false);
      setStartHtml(html);
      if (when === "now" || when === "keep") setLive(true);
      const names = periodNames(picked.map((p) => p.period));
      setDone(
        when === "draft"
          ? { title: "Saved as a draft", more: "Only you can see it." }
          : when === "later"
            ? { title: `Scheduled for ${dayTime(appears!)}`, more: "Students see nothing until then. You can still change it." }
            : when === "now"
              ? { title: `Posted to ${names}`, more: `${many} ${students === 1 ? "sees" : "see"} it on Home and at the top of the class page.` }
              : { title: "Changes saved", more: "If you changed the title or the message, it shows as new again to students who had seen it." },
      );
    });
  };

  const remove = async () => {
    if (!postId) return;
    if (!(await askConfirm({ message: "Delete this post? Students stop seeing it everywhere, and it can’t be brought back.", action: "Delete post" }))) return;
    start(async () => {
      const r = await deleteClassPost(postId);
      if (r.error) return setError(r.error);
      setDirty(false);
      router.push(classNewsPath());
    });
  };

  if (done) {
    return (
      <div role="status" className="panel px-4 py-5" data-testid="post-done">
        <h2 ref={doneTitle} tabIndex={-1} className="text-lg font-bold text-navy outline-none">
          {done.title}
        </h2>
        <p className="mt-1 text-sm text-slate-700">{done.more}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={classNewsPath()} className="btn btn-main">
            See all class news
          </Link>
          <button
            type="button"
            className="btn btn-plain"
            onClick={() => {
              setDone(null);
              if (postId) window.history.replaceState(window.history.state, "", editClassNewsPath(postId));
            }}
          >
            Edit it
          </button>
        </div>
      </div>
    );
  }

  const label = "block text-sm font-semibold text-slate-900";
  const radio = "flex min-h-9 items-center gap-2 text-sm";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" data-testid="post-form">
      <fieldset disabled={!ready} className="min-w-0 space-y-5">
        <div>
          <label htmlFor={`${id}-title`} className={label}>
            Title
          </label>
          <input id={`${id}-title`} type="text" maxLength={TITLE_MOST} className="box-input mt-1 w-full px-3" value={title} onChange={(e) => change(setTitle)(e.target.value)} />
        </div>
        <FullEditor level="full" label="Message" value={startHtml} onChange={change(setHtml)} testId="post-message" files={uploads} />
        <fieldset>
          <legend className={label}>Who sees it</legend>
          <div className="mt-1 space-y-1">
            {courses.map(([courseId, name]) => (
              <div key={courseId} role="group" aria-label={name} className="grid gap-x-4 sm:grid-cols-[11rem_1fr]">
                <span className="flex min-h-9 items-center text-sm text-slate-700">{name}</span>
                <div className="flex flex-wrap gap-x-6">
                  {periods
                    .filter((p) => p.courseId === courseId)
                    .map((p) => (
                      <label key={p.classId} className={radio}>
                        <input
                          type="checkbox"
                          checked={who.has(p.classId)}
                          onChange={() => {
                            const next = new Set(who);
                            if (!next.delete(p.classId)) next.add(p.classId);
                            change(setWho)(next);
                          }}
                        />
                        <span>
                          {p.period} <span className="text-slate-600">({p.students})</span>
                        </span>
                      </label>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-5 sm:grid-cols-2">
          {live ? (
            <div>
              <p className={label}>When it appears</p>
              <p className="mt-2 text-sm text-slate-700">It’s already posted.</p>
            </div>
          ) : (
            <fieldset>
              <legend className={label}>When it appears</legend>
              <div className="mt-1">
                <label className={radio}>
                  <input type="radio" name={`${id}-when`} checked={!later} onChange={() => change(setLater)(false)} />
                  Now
                </label>
                <label className={radio}>
                  <input type="radio" name={`${id}-when`} checked={later} onChange={() => change(setLater)(true)} />
                  Later
                </label>
                {later && <input type="datetime-local" aria-label="Day and time" className="box-input mt-1 px-2" value={at} onChange={(e) => change(setTypedAt)(e.target.value)} />}
              </div>
            </fieldset>
          )}
          <div>
            <label htmlFor={`${id}-stops`} className={label}>
              Stops showing on Home
            </label>
            <select id={`${id}-stops`} className="box-input mt-2" value={showsFor} onChange={(e) => change(setShowsFor)(e.target.value as ShowsFor)}>
              {SHOWS_FOR.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-sm text-slate-600">It stays in All class news after that.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-itemline pt-4">
          <button type="button" className="btn btn-main" disabled={pending} aria-busy={pending} onClick={() => save(live ? "keep" : later ? "later" : "now")} data-testid="post-save">
            {live ? "Save changes" : later ? `Schedule${appears && !Number.isNaN(appears.getTime()) ? ` for ${day(appears)}` : ""}` : `Post to ${many}`}
          </button>
          {!live && (
            <button type="button" className="btn btn-plain" disabled={pending} onClick={() => save("draft")}>
              Save as draft
            </button>
          )}
          {postId && (
            <button type="button" className="btn btn-remove" disabled={pending} onClick={remove}>
              Delete
            </button>
          )}
          {error && (
            <p role="alert" className="text-sm font-semibold text-red-800">
              {error}
            </p>
          )}
        </div>
      </fieldset>
      <aside className="space-y-2" aria-label="What students see">
        <h2 className="text-sm font-semibold text-slate-900">What students see</h2>
        <div className="rounded-lg border border-itemline px-4 py-3 text-sm" data-testid="post-preview">
          <p className="flex items-center justify-between gap-2 text-slate-600">
            <span>{andList(pickedCourses) || "Class"}</span>
            <NavyTag>New</NavyTag>
          </p>
          <h3 className="mt-1 text-base font-semibold text-slate-900">{title.trim() || "Title"}</h3>
          <RichContent html={html} files={previewFiles(uploads.files)} className="mt-1 text-slate-900" />
          <p className="mt-2 text-slate-600">
            {teacher} · {appears && !Number.isNaN(appears.getTime()) ? dayTime(appears) : now ? postedText(live && post?.appearsAt ? post.appearsAt : now.toISOString(), now) : ""}
          </p>
          <div className="mt-3">
            <span className="btn btn-plain" aria-hidden="true">
              Dismiss
            </span>
          </div>
        </div>
        <p className="text-sm text-slate-600">Students can’t reply.</p>
      </aside>
    </div>
  );
}

const isAhead = (iso: string) => Date.parse(iso) > Date.now();

/** Tomorrow at 7 in the morning: a start for "Later". */
function tomorrowMorning(now: Date): string {
  return isoToLocalInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 7).toISOString());
}

/** The editor's files, as the preview reads them. */
function previewFiles(files: ReturnType<typeof useFileUploads>["files"]): FileMap {
  return Object.fromEntries(Object.entries(files).map(([id, f]) => [id, { url: f.url, downloadUrl: f.url, name: f.name, bytes: f.bytes, mime: f.mime }]));
}
