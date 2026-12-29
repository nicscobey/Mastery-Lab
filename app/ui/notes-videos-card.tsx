"use client";

import { useId, useRef, useState } from "react";
import { Card } from "@/app/ui/card";
import { ChoiceList } from "@/app/ui/choice-list";
import { askConfirm } from "@/app/ui/confirm";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { ShareHelp, StatusLine } from "@/app/ui/notes-files";
import { PlayIcon } from "@/app/ui/notes-videos";
import { openHere, PopUp } from "@/app/ui/pop-up";
import { useTransition } from "@/app/ui/use-transition";
import { COMES_WITH, readVideoLink, VIDEO_STEPS, VIDEO_TITLE_MAX, videoSite, videoStatus, watchUrl, type NotesVideo, type Sharing, type VideoRef } from "@/lib/notes";
import { checkNotesVideo, checkVideoLink, orderNotesVideos, removeNotesVideo, saveNotesVideo, type NotesResult } from "@/lib/notes-actions";

// Notes' videos for their teachers (docs/notes-design.md): recordings kept on
// another site, in order, each opening with the handout or the answer key.

type Props = {
  courseId: string;
  noteId: string;
  videos: NotesVideo[];
  canEdit: boolean;
  /** Some period has the answer key. */
  given: boolean;
  /** "Period 2 has the answer key, so its students get this…"; "" when none has it. */
  opensNow: string;
  /** There's nothing else in the notes, so one video has to stay. */
  last: boolean;
};

export function VideosCard({ courseId, noteId, videos, canEdit, given, opensNow, last }: Props) {
  /** "new", a video being changed, or nothing. */
  const [editing, setEditing] = useState<"new" | NotesVideo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (action: () => Promise<NotesResult>) =>
    start(async () => {
      setError(null);
      const r = await action();
      if (r.error) setError(r.error);
    });
  const move = (from: number, to: number) => {
    const ids = videos.map((v) => v.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    run(() => orderNotesVideos(courseId, noteId, ids));
  };
  const remove = async (v: NotesVideo) => {
    if (!(await askConfirm({ message: `Take the video “${v.title}” out of these notes? The recording itself stays in ${videoSite(v.video)}.`, action: "Take it out" }))) return;
    run(() => removeNotesVideo(courseId, noteId, v.id));
  };
  return (
    <Card title="Videos" description="Your recordings. Add as many as you like.">
      <div data-testid="notes-videos">
        {videos.length > 0 && (
          <ol className="divide-y divide-slate-300">
            {videos.map((v, i) => (
              <VideoRow
                key={v.id}
                v={v}
                canEdit={canEdit}
                given={given}
                pending={pending}
                onUp={i > 0 ? () => move(i, i - 1) : undefined}
                onDown={i < videos.length - 1 ? () => move(i, i + 1) : undefined}
                onWhen={(comesWith) => run(() => saveNotesVideo(courseId, noteId, v.id, { comesWith }))}
                onCheck={(school) => run(() => checkNotesVideo(courseId, noteId, v.id, school))}
                onEdit={() => setEditing(v)}
                onRemove={last && videos.length === 1 ? undefined : () => void remove(v)}
              />
            ))}
          </ol>
        )}
        {videos.length === 0 && !canEdit && <p className="p-4 text-sm text-slate-600">No videos yet.</p>}
        {error && (
          <Message kind="bad" role="alert" className="mx-4 mb-3" testId="notes-videos-error">
            <p>{error}</p>
          </Message>
        )}
        {canEdit && (
          <div className={`px-4 py-3 ${videos.length > 0 ? "border-t border-slate-300" : ""}`}>
            <button type="button" className={secondaryButtonClass} onClick={() => setEditing("new")} data-testid="add-video">
              + Add a video
            </button>
          </div>
        )}
      </div>
      {editing && <VideoPopUp courseId={courseId} noteId={noteId} video={editing === "new" ? null : editing} opensNow={opensNow} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function VideoRow({
  v,
  canEdit,
  given,
  pending,
  onUp,
  onDown,
  onWhen,
  onCheck,
  onEdit,
  onRemove,
}: {
  v: NotesVideo;
  canEdit: boolean;
  given: boolean;
  pending: boolean;
  onUp?: () => void;
  onDown?: () => void;
  onWhen: (comesWith: NotesVideo["comesWith"]) => void;
  onCheck: (school?: boolean) => void;
  onEdit: () => void;
  onRemove?: () => void;
}) {
  const id = useId();
  const [help, setHelp] = useState(false);
  const status = videoStatus(v, given);
  const canFix = status.fix || v.school;
  return (
    <li className="grid items-start gap-x-5 gap-y-3 px-4 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[auto_minmax(0,1fr)_15rem_auto]" data-testid="notes-video-row">
      <a
        href={watchUrl(v.video)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Watch “${v.title}” in ${videoSite(v.video)} (opens in a new tab)`}
        className="flex h-14 w-24 shrink-0 items-center justify-center rounded-md bg-navy text-white max-sm:hidden"
      >
        <PlayIcon className="size-6" />
      </a>
      <div className="min-w-0 text-sm">
        <p className="text-base font-semibold [overflow-wrap:anywhere] text-slate-900">{v.title}</p>
        <p className="text-slate-600">{videoSite(v.video)}</p>
        <StatusLine status={status} testId="notes-video-status" />
        {canEdit && (
          <div className="mt-2 flex flex-wrap gap-2">
            {canFix && v.sharing !== "unknown" && (
              <button type="button" className={smallSecondaryButtonClass} aria-expanded={help} onClick={() => setHelp(!help)}>
                How to share it
              </button>
            )}
            {canFix && (
              <button type="button" className={smallSecondaryButtonClass} disabled={pending} onClick={() => onCheck()}>
                Check again
              </button>
            )}
            <button type="button" className={smallSecondaryButtonClass} onClick={onEdit}>
              Change title or link<span className="sr-only"> of “{v.title}”</span>
            </button>
            {onRemove && (
              <button type="button" className="btn btn-small btn-remove" onClick={onRemove}>
                Take out<span className="sr-only"> “{v.title}”</span>
              </button>
            )}
          </div>
        )}
        {canEdit && help && canFix && <VideoHelp video={v.video} checking={pending} school={v.school} onCheck={() => onCheck()} onSchool={(school) => onCheck(school)} />}
      </div>
      {canEdit ? (
        <label htmlFor={`${id}-when`} className="text-sm font-semibold text-navy sm:col-start-2 lg:col-start-3">
          Students get it
          <select
            id={`${id}-when`}
            className="box-input mt-1 block w-full px-2 font-normal"
            value={v.comesWith}
            disabled={pending}
            onChange={(e) => onWhen(e.target.value as NotesVideo["comesWith"])}
          >
            {COMES_WITH.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-sm">{COMES_WITH.find((c) => c.id === v.comesWith)?.label}</p>
      )}
      {canEdit && (
        <div className="flex items-center sm:col-start-2 lg:col-start-4 lg:pt-5">
          <button type="button" className="icon-button" aria-label={`Move “${v.title}” up`} disabled={!onUp || pending} onClick={onUp}>
            ↑
          </button>
          <button type="button" className="icon-button" aria-label={`Move “${v.title}” down`} disabled={!onDown || pending} onClick={onDown}>
            ↓
          </button>
        </div>
      )}
    </li>
  );
}

const VideoHelp = ({ video, onSchool, ...rest }: { video: VideoRef; checking: boolean; school: boolean; onCheck: () => void; onSchool: (school: boolean) => void }) => (
  <ShareHelp site={videoSite(video)} steps={VIDEO_STEPS[video.provider]} href={watchUrl(video)} onSchool={video.provider === "drive" ? onSchool : undefined} {...rest} />
);

/** "Add a video", or changes to one: its link, checked as soon as it's there, its title, and when students get it. */
function VideoPopUp({ courseId, noteId, video, opensNow, onClose }: { courseId: string; noteId: string; video: NotesVideo | null; opensNow: string; onClose: () => void }) {
  const id = useId();
  const [link, setLink] = useState(video ? watchUrl(video.video) : "");
  const [found, setFound] = useState<{ video: VideoRef; sharing: Sharing | null } | null>(video && { video: video.video, sharing: video.sharing });
  const [school, setSchool] = useState(video?.school ?? false);
  const [title, setTitle] = useState(video?.title ?? "");
  const [comesWith, setComesWith] = useState<NotesVideo["comesWith"]>(video?.comesWith ?? "student");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** The link as it is now: an answer about an earlier one is dropped. */
  const latest = useRef(link);

  const check = async (asked: string) => {
    setChecking(true);
    const r = await checkVideoLink(asked).catch(() => ({ error: "Couldn’t reach STEMwise. Check your connection." }));
    if (latest.current !== asked) return;
    setChecking(false);
    if ("error" in r) return setProblem(r.error);
    setFound({ video: r.video, sharing: r.sharing });
    if (r.title) setTitle((t) => (t.trim() ? t : r.title));
  };
  const type = (text: string) => {
    latest.current = text;
    setLink(text);
    setProblem(null);
    setError(null);
    setSchool(false);
    setChecking(false);
    const r = text.trim() ? readVideoLink(text) : null;
    setFound(r && "video" in r ? { video: r.video, sharing: null } : null);
    if (r && "video" in r) void check(text);
  };
  const save = () => {
    if (!found) return setError(problem ?? "Paste a link to the video.");
    if (!title.trim()) return setError("Give the video a title.");
    setError(null);
    start(async () => {
      // Left as it was: nothing to ask its site again.
      const same = video !== null && link === watchUrl(video.video) && school === video.school;
      const r = await saveNotesVideo(courseId, noteId, video?.id ?? null, { ...(!same && { link, school }), title, comesWith });
      if (r.error) setError(r.error);
      else onClose();
    });
  };
  const status = found?.sharing ? videoStatus({ video: found.video, sharing: found.sharing, school, comesWith: "student" }) : null;
  return (
    <PopUp
      title={video ? "Change this video" : "Add a video"}
      onClose={onClose}
      testId="video-pop-up"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={pending} aria-busy={pending} className={primaryButtonClass} data-testid="video-save">
            {pending ? "Saving…" : video ? "Save" : "Add video"}
          </button>
        </>
      }
    >
      <p id={`${id}-about`} className="text-sm text-slate-600">
        Paste a link from Google Drive, YouTube, Vimeo or Loom. The recording stays where it is.
      </p>
      <label className="mt-3 block font-bold text-navy">
        Link
        <input
          value={link}
          onChange={(e) => type(e.target.value)}
          // Halfway through typing isn't wrong yet.
          onBlur={() => {
            const r = link.trim() ? readVideoLink(link) : null;
            if (r && "error" in r) setProblem(r.error);
          }}
          ref={openHere}
          inputMode="url"
          autoComplete="off"
          aria-describedby={`${id}-about ${id}-status`}
          aria-invalid={problem !== null || undefined}
          className={`${inputClass} font-normal`}
          data-testid="video-link"
        />
      </label>
      <div id={`${id}-status`} role="status">
        {checking && !status ? <p className="mt-1.5 text-sm">Checking the link…</p> : status && <StatusLine status={status} testId="video-status" />}
        {problem && <p className="mt-1.5 text-sm font-semibold text-red-700">{problem}</p>}
      </div>
      {found && status && (status.fix || school) && <VideoHelp video={found.video} checking={checking} school={school} onCheck={() => void check(link)} onSchool={setSchool} />}
      <label className="mt-4 block font-bold text-navy">
        Title
        <input value={title} maxLength={VIDEO_TITLE_MAX} onChange={(e) => (setError(null), setTitle(e.target.value))} placeholder="e.g. Walking through the slides" className={`${inputClass} font-normal`} data-testid="video-title" />
      </label>
      <div className="mt-4">
        <ChoiceList label="When do students get it?" choices={COMES_WITH.map((c) => ({ value: c.id, label: c.label, says: c.says }))} value={comesWith} onChange={setComesWith} testId="video-when" />
      </div>
      {comesWith === "finished" && opensNow && <p className="mt-2 text-sm">{opensNow}</p>}
      {error && (
        <Message kind="bad" role="alert" className="mt-3">
          <p>{error}</p>
        </Message>
      )}
    </PopUp>
  );
}
