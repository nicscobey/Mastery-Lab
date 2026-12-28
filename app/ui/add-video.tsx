"use client";

import { useId, useState, type FormEvent } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { VideoLinkField, type CheckedVideo } from "@/app/ui/video-link-field";
import { addVideo } from "@/lib/video-actions";
import { formatTime, parseTime, trimProblem } from "@/lib/videos";

// "+ New › Video" and "+ Add to unit › Video here" (docs/unit-videos-design.md,
// Teacher 1): paste a link, STEMwise shows what it found, the title students
// see (from the video), an optional trim and where it goes in the unit; then
// "Add video and open it".

export function AddVideoPanel({
  courseId,
  unitId,
  unitTitle,
  items,
  onDone,
}: {
  courseId: string;
  /** Null = No unit. */
  unitId: string | null;
  unitTitle: string;
  /** The unit's items in order, for "Where it goes". */
  items: { title: string }[];
  onDone: () => void;
}) {
  const id = useId();
  const [video, setVideo] = useState<CheckedVideo | null>(null);
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [trim, setTrim] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [position, setPosition] = useState("end");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const startSec = trim ? parseTime(start) : null;
  const endSec = trim ? parseTime(end) : null;
  const badTime = trim && ((start.trim() !== "" && startSec === null) || (end.trim() !== "" && endSec === null));
  const trimError = badTime ? "Use times like 1:30 or 12:05." : trim ? trimProblem(startSec, endSec, video?.durationSeconds ?? null) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!video) {
      setError("Paste a video link first, and wait for STEMwise to check it.");
      return;
    }
    if (!title.trim()) {
      setError("Give the video a title students will see.");
      return;
    }
    if (trimError) {
      setError(trimError);
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const r = await addVideo(courseId, unitId, {
          link: video.link,
          title,
          thumbnailUrl: video.thumbnailUrl,
          durationSeconds: video.durationSeconds,
          startSeconds: startSec !== null && startSec > 0 ? startSec : null,
          endSeconds: endSec,
          position: position === "end" ? null : Number(position),
        });
        if (r?.error) setError(r.error);
      } catch (err) {
        // redirect() after a successful add throws on purpose; let it through.
        if (err && typeof err === "object" && "digest" in err) throw err;
        setError("Couldn't add the video. Check your connection and try again.");
      }
    });
  };

  return (
    <form
      onSubmit={submit}
      aria-labelledby={`${id}-title`}
      className="space-y-4 panel p-5"
      data-testid="add-video"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`${id}-title`} className="text-base font-semibold text-slate-900">
            Add a video to {unitTitle}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Students watch it inside STEMwise, and their place saves as they go. You can add questions afterwards.
          </p>
        </div>
        <button type="button" className={secondaryButtonClass} onClick={onDone}>
          Cancel
        </button>
      </div>

      <VideoLinkField
        autoFocus
        onChecked={(v) => {
          setVideo(v);
          if (v && !titleTouched) setTitle(v.title);
        }}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-900">
          Title students see
          <input
            value={title}
            maxLength={200}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleTouched(true);
            }}
            placeholder="Graphing motion video"
            className={inputClass}
            data-testid="video-title"
          />
        </label>
        <label className="block text-sm font-medium text-slate-900">
          Where it goes in {unitTitle}
          <select value={position} onChange={(e) => setPosition(e.target.value)} className={inputClass}>
            <option value="end">At the end</option>
            {items.map((item, i) => (
              <option key={i} value={i + 1}>
                Before {item.title}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">Play only part of it</legend>
        <label className="flex items-center gap-2 text-sm text-slate-900">
          <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} className="size-4" />
          Play only part of it
        </label>
        {trim && (
          <div className="flex flex-wrap items-end gap-3 pl-6">
            <label className="block text-sm text-slate-700">
              Start at
              <input value={start} onChange={(e) => setStart(e.target.value)} placeholder="0:00" className={`${inputClass} w-24`} />
            </label>
            <label className="block text-sm text-slate-700">
              Stop at
              <input
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                placeholder={video?.durationSeconds ? formatTime(video.durationSeconds) : "the end"}
                className={`${inputClass} w-24`}
              />
            </label>
            {trimError && (
              <p role="alert" className="text-sm text-red-700">
                {trimError}
              </p>
            )}
          </div>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <button type="submit" className={primaryButtonClass} disabled={pending || !video} aria-busy={pending} data-testid="add-video-submit">
          {pending ? "Adding…" : "Add video and open it"}
        </button>
      </div>
    </form>
  );
}
