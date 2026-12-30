"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { NavyTag, homeLink } from "@/app/ui/home/panels";
import { postedText } from "@/app/ui/home/times";
import { openHelp } from "@/app/ui/help/open-help";
import { KindIcon } from "@/app/ui/kind-tag";
import { BellIcon } from "@/app/ui/icons";
import { CloseIcon } from "@/app/ui/pop-up";
import { newsChanged, openNews, readAllNews, useNews } from "@/app/ui/news/use-news";
import { useNow } from "@/app/ui/use-now";
import { OverPage } from "@/app/ui/over-page";
import { minutesAgo } from "@/lib/home-items";
import { HELP_ICONS, isHelpKind } from "@/lib/help";
import { OPENS_HELP, type NewsIcon, type NewsItem } from "@/lib/news";
import { NEWS_SETTINGS } from "@/lib/paths";

// News (docs/home-news-design.md §6): a button in the slim menu on computers,
// a bell in the bar on phones, and the list it opens over the page.

/** Lines shown before "See older news". */
const FIRST = 8;

export function NewsButton({ bar = false, className }: { bar?: boolean; className: string }) {
  const { news, failed } = useNews();
  const now = useNow();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [older, setOlder] = useState(false);
  const [error, setError] = useState(false);
  const id = useId();
  const items = news?.items ?? [];
  const fresh = items.filter((i) => i.isNew).length;

  useEffect(() => {
    if (!open) return;
    title.current?.focus();
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  // Older than an hour: the day and time say more.
  const when = (at: string) => {
    if (!now) return "";
    const text = now.getTime() - Date.parse(at) < 3_600_000 ? minutesAgo(at, now.getTime()) : postedText(at, now);
    return text[0].toUpperCase() + text.slice(1);
  };

  return (
    <div
      ref={box}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={fresh > 0 ? `News, ${fresh} new` : "News"}
        data-tour={bar ? "news-bell" : "nav-news"}
        className={className}
        onClick={() => {
          setOpen(!open);
          setOlder(false);
          setError(false);
        }}
      >
        <span className="relative">
          <BellIcon className={bar ? "size-6" : "size-5"} />
          {fresh > 0 && (
            <span className={`absolute -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-late px-1.5 text-xs font-bold tabular-nums text-lateink ${bar ? "left-2.5" : "left-3.5"}`} data-testid="news-count">
              {fresh}
            </span>
          )}
        </span>
        {!bar && "News"}
      </button>
      <section
        id={id}
        hidden={!open}
        aria-label="News"
        data-testid="news-list"
        className={`panel fixed z-40 overflow-y-auto shadow-xl ${bar ? "inset-x-0 top-14 max-h-[calc(100dvh-3.5rem-var(--student-bar,0px))] rounded-none" : "top-3 left-[88px] max-h-[calc(100dvh-1.5rem-var(--student-bar,0px))] w-[400px]"}`}
      >
        <header className="bar sticky top-0 z-10 flex items-center justify-between gap-3 py-1 pr-2 pl-4">
          <h2 ref={title} tabIndex={-1} className="text-lg font-bold outline-none">
            News
          </h2>
          <button type="button" aria-label="Close news" className="pop-up-close" onClick={close}>
            <CloseIcon />
          </button>
          <OverPage />
        </header>
        {!news ? (
          <p role="status" className="px-4 py-3 text-sm text-slate-700">
            {failed ? "The news couldn’t be loaded. Check your connection." : "Loading…"}
          </p>
        ) : fresh > 0 ? (
          <div className="flex items-center justify-between gap-3 border-b border-itemline px-4 py-2 text-sm">
            <span className="text-slate-700">{fresh} new</span>
            <button
              type="button"
              className="btn btn-small btn-plain"
              onClick={async () => {
                const ok = await readAllNews();
                setError(!ok);
                if (ok) title.current?.focus();
              }}
            >
              Mark all as read
            </button>
          </div>
        ) : (
          <p className="border-b border-itemline px-4 py-3 text-sm text-slate-700">You’re up to date.</p>
        )}
        {error && (
          <p role="alert" className="border-b border-itemline px-4 py-2 text-sm text-red-800">
            That didn’t save. Check your connection, then try again.
          </p>
        )}
        {(news?.partial || (news && failed)) && (
          <p className="border-b border-itemline px-4 py-2 text-sm text-slate-700">
            Some news couldn’t be loaded.{" "}
            <button type="button" className={homeLink} onClick={newsChanged}>
              Try again
            </button>
          </p>
        )}
        <ul className="divide-y divide-slate-200 text-sm">
          {(older ? items : items.slice(0, FIRST)).map((i) => (
            <li key={i.key}>
              <Line
                item={i}
                onOpen={() => {
                  openNews(i.key);
                  setOpen(false);
                }}
              >
                <span className="pt-0.5 text-navy">
                  <Icon of={i.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block break-words text-slate-900 ${i.isNew ? "font-semibold" : ""}`}>{i.title}</span>
                  <span className="mt-0.5 block text-slate-600">
                    {i.detail} · {when(i.at)}
                  </span>
                </span>
                {i.isNew && <NavyTag>New</NavyTag>}
              </Line>
            </li>
          ))}
        </ul>
        <p className="flex flex-wrap items-center justify-between gap-3 border-t border-itemline px-4 py-3 text-sm">
          {items.length > FIRST && !older ? (
            <button type="button" className={homeLink} onClick={() => setOlder(true)}>
              See older news
            </button>
          ) : (
            <span className="text-slate-600">News stays here for 14 days.</span>
          )}
          <Link href={NEWS_SETTINGS} className={homeLink} onClick={() => setOpen(false)}>
            News settings
          </Link>
        </p>
      </section>
    </div>
  );
}

/** A line opens its page, or Help itself for something sent with it. */
function Line({ item, onOpen, children }: { item: NewsItem; onOpen: () => void; children: React.ReactNode }) {
  const look = "flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50";
  if (item.href !== OPENS_HELP) {
    return (
      <Link href={item.href} prefetch={false} className={look} onClick={onOpen}>
        {children}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={look}
      onClick={() => {
        onOpen();
        openHelp("mine");
      }}
    >
      {children}
    </button>
  );
}

const PATHS: Partial<Record<NewsIcon, string>> = {
  left: "M8 4.5v4.5M8 11.5v.1M8 1.8 14.5 13.5h-13z",
  person: "M8 8a2.8 2.8 0 1 0 0-5.6A2.8 2.8 0 0 0 8 8M2.5 14c.4-2.8 2.6-4 5.5-4s5.1 1.2 5.5 4",
  calendar: "M2.5 4h11v9.500h-11zM2.5 7h11M5.5 2.5V5M10.5 2.5V5",
  class: "M2 3h12v7.500H2zM5.500 13.500 8 10.500l2.500 3M8 1.500V3",
  file: "M9 2H4.5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5.500zM9 2v3.500h3.500",
  news: "M2.5 6.500v3h2.500l6 3.500V3L5 6.500zM13.5 6.500v3",
  score: "M3 4.5l1.2 1.2L6.5 3.5M3 10.5l1.2 1.2 2.3-2.2M9 5h4M9 11h4",
  note: "M2.5 3h11v8H7.500l-3 2.500V11h-2z",
};

function Icon({ of }: { of: NewsIcon }) {
  const path = isHelpKind(of) ? HELP_ICONS[of] : PATHS[of];
  if (!path) return <KindIcon kind={of as "handin" | "practice" | "lab" | "test" | "video"} />;
  return (
    <svg viewBox="0 0 16 16" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}
