"use client";

import { useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { checkVideoLink } from "@/lib/video-actions";
import type { VideoLookup } from "@/lib/video-lookup";
import { formatTime, SOURCE_LABELS } from "@/lib/videos";

export type CheckedVideo = Extract<VideoLookup, { ok: true }>;

/**
 * Paste a link: STEMwise checks it (on paste, on Enter, or with Check link)
 * and shows what it found: thumbnail, title, length, "✓ Plays inside
 * STEMwise". A bad link says what to do instead.
 */
export function VideoLinkField({
  label = "Video link",
  onChecked,
  autoFocus = false,
}: {
  label?: string;
  /** The checked video, or null while the link is empty, changed or wrong. */
  onChecked: (video: CheckedVideo | null) => void;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [result, setResult] = useState<VideoLookup | null>(null);
  const [pending, startTransition] = useTransition();
  const last = useRef("");

  const check = (value: string) => {
    const link = value.trim();
    if (!link || link === last.current) return;
    last.current = link;
    startTransition(async () => {
      let r: VideoLookup;
      try {
        r = await checkVideoLink(link);
      } catch {
        r = { ok: false, error: "Couldn't check the link. Check your connection and try again." };
        last.current = "";
      }
      if (last.current !== link && last.current !== "") return;
      setResult(r);
      onChecked(r.ok ? r : null);
    });
  };

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={`${id}-link`} className="block text-sm font-medium text-slate-900">
          {label}
        </label>
        <p id={`${id}-hint`} className="text-xs text-slate-600">
          YouTube, Vimeo or Google Drive, or a link that ends in .mp4 or .webm.
        </p>
        <div className="mt-1 flex flex-wrap gap-2">
          <input
            id={`${id}-link`}
            type="url"
            inputMode="url"
            autoComplete="off"
            autoFocus={autoFocus}
            value={text}
            aria-describedby={`${id}-hint ${id}-result`}
            placeholder="https://www.youtube.com/watch?v=…"
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value.trim() !== last.current) {
                setResult(null);
                onChecked(null);
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (pasted) setTimeout(() => check(pasted), 0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                last.current = "";
                check(text);
              }
            }}
            className={`${inputClass} mt-0 min-w-0 flex-1`}
            data-testid="video-link"
          />
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={pending || text.trim() === ""} aria-busy={pending}
            onClick={() => {
              last.current = "";
              check(text);
            }}
          >
            {pending ? "Checking…" : "Check link"}
          </button>
        </div>
      </div>
      <div id={`${id}-result`} aria-live="polite">
        {pending && (
          <div className="flex gap-3" aria-label="Checking the video">
            <div className="aspect-video w-36 shrink-0 animate-pulse rounded-md bg-slate-200" />
            <div className="flex-1 space-y-2 pt-1">
              <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-slate-200" />
            </div>
          </div>
        )}
        {!pending && result && !result.ok && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="video-link-error">
            {result.error}
          </p>
        )}
        {!pending && result?.ok && <VideoPreviewCard video={result} />}
      </div>
    </div>
  );
}

function VideoPreviewCard({ video }: { video: CheckedVideo }) {
  return (
    <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3" data-testid="video-link-preview">
      {video.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a provider's thumbnail, any size
        <img src={video.thumbnailUrl} alt="" className="aspect-video w-36 shrink-0 rounded-md object-cover" />
      ) : (
        <div aria-hidden className="flex aspect-video w-36 shrink-0 items-center justify-center rounded-md bg-slate-200 text-2xl text-slate-500">
          ▶
        </div>
      )}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-slate-900">{video.title || "Untitled video"}</p>
        <p className="text-slate-600">
          {SOURCE_LABELS[video.link.source]}
          {video.durationSeconds !== null && ` · ${formatTime(video.durationSeconds)}`}
        </p>
        {video.embeddable && <p className="mt-1 font-medium text-emerald-700">✓ Plays inside STEMwise</p>}
        {video.note && <p className="mt-1 text-slate-600">{video.note}</p>}
      </div>
    </div>
  );
}
