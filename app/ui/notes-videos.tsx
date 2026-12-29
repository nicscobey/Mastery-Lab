"use client";

import { useState } from "react";
import { Card } from "@/app/ui/card";
import { embedSandbox } from "@/lib/embeds";
import { playUrl, videoSite, videoStuck, watchUrl, type NotesVideo } from "@/lib/notes";

/** Notes' videos, for a student or an observer (docs/notes-design.md): one plays, the rest are listed under it. */
export function NotesVideos({ videos, answersFirst = false, className = "" }: { videos: NotesVideo[]; answersFirst?: boolean; className?: string }) {
  const [chosen, setChosen] = useState(() => (answersFirst && videos.find((v) => v.comesWith === "finished")?.id) || videos[0].id);
  const now = videos.find((v) => v.id === chosen) ?? videos[0];
  const site = videoSite(now.video);
  const src = playUrl(now.video);
  const link = (words: string) => (
    <a href={watchUrl(now.video)} target="_blank" rel="noopener noreferrer" className="font-semibold text-navy underline underline-offset-2">
      {words} {site}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
  return (
    <Card title="Videos" className={className}>
      <div className="p-3 text-sm" data-testid="notes-video" data-video={now.id}>
        {videoStuck(now) || !src ? (
          <div className="rounded-lg border border-box bg-gray px-5 py-8 text-center">
            <p className="font-semibold text-navy">{now.title}</p>
            <p className="mt-1">This video can’t be played yet, because it isn’t shared with students. Tell your teacher.</p>
            <p className="mt-2">Shared since? {link("Open it in")}</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-box">
            {/* Its own key: a frame given another address would add a stop to Back. */}
            <iframe
              key={now.id}
              src={src}
              title={now.title}
              sandbox={embedSandbox(now.video)}
              referrerPolicy="strict-origin-when-cross-origin"
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
              className="aspect-video w-full bg-navy"
            />
            <p className="px-4 py-3">
              <b className="block [overflow-wrap:anywhere] text-navy">{now.title}</b>
              Doesn’t play? {link("Open it in")}
            </p>
          </div>
        )}
      </div>
      {videos.length > 1 && (
        <ul className="divide-y divide-slate-300 border-t border-slate-300" data-testid="notes-video-list">
          {videos.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => setChosen(v.id)}
                aria-current={v.id === now.id || undefined}
                className={`flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left text-navy ${v.id === now.id ? "bg-gray font-bold" : "font-semibold hover:bg-gray"}`}
              >
                <PlayIcon className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{v.title}</span>
                <span className="shrink-0 text-sm font-normal text-slate-600">{v.id === now.id ? "Showing" : videoSite(v.video)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function PlayIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M5 3.500v9l7.500-4.500z" />
    </svg>
  );
}
