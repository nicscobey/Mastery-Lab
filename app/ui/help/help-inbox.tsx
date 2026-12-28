"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { HelpKindIcon, HelpTag } from "@/app/ui/help/note-parts";
import { homeLink } from "@/app/ui/home/panels";
import { PostedAt } from "@/app/ui/home/times";
import { newsChanged } from "@/app/ui/news/use-news";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import {
  HELP_KINDS,
  HELP_STATUSES,
  KIND_WORD,
  REPLY_MOST,
  ROLE_WORD,
  STATUS_WORD,
  callName,
  doneText,
  forClaude,
  nextStep,
  oneLine,
  type HelpKind,
  type HelpNote,
  type HelpStatus,
} from "@/lib/help";
import { helpPicture, joinHelp, passHelpOn, setHelpStatus, splitHelp, undoHelpStatus } from "@/lib/help-actions";

// Admin › Problems and ideas (docs/help-design.md §5): the list, and the one
// that's open beside it (on a phone: the list, then the one you open).

const LOST = "That didn’t save. Check your connection, then try again.";
type From = "all" | "student" | "teacher" | "observer" | "office";
const isFrom = (n: HelpNote, from: From) => from === "all" || n.role === from || (from === "teacher" && n.role === "admin");

export function HelpInbox({ notes }: { notes: HelpNote[] }) {
  const [tab, setTab] = useState<HelpStatus>("new");
  const [kind, setKind] = useState<HelpKind | "all">("all");
  const [from, setFrom] = useState<From>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const detail = useRef<HTMLElement>(null);
  const list = useRef<HTMLElement>(null);

  const shown = notes.filter((n) => n.status === tab && (kind === "all" || n.kind === kind) && isFrom(n, from));
  const picked = shown.find((n) => n.id === openId) ?? null;
  // On a computer the first one is open until another is picked; a phone starts at the list.
  const current = picked ?? shown[0] ?? null;
  const phoneList = picked ? "max-lg:hidden" : "";

  // A phone goes from the list to the one opened: start at its top, and say so.
  useEffect(() => {
    if (!openId || !window.matchMedia("(max-width: 1023px)").matches) return;
    window.scrollTo(0, 0);
    detail.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [openId]);

  const go = (to: HelpStatus) => {
    setTab(to);
    setOpenId(null);
  };

  return (
    <>
      <div className="space-y-4">
        <h2 className="sr-only">Problems and ideas</h2>
        <div className={`flex flex-wrap items-center gap-2 ${phoneList}`}>
          <div role="group" aria-label="Show" className="segments max-sm:w-full">
            {HELP_STATUSES.map((s) => (
              <button key={s} type="button" className="segment px-3 max-sm:flex-1 max-sm:px-1" aria-pressed={s === tab} onClick={() => go(s)}>
                {`${STATUS_WORD[s]} (${notes.filter((n) => n.status === s).length})`}
              </button>
            ))}
          </div>
          <select aria-label="Kind" className="box-input px-2" value={kind} onChange={(e) => setKind(e.target.value as HelpKind | "all")}>
            <option value="all">Every kind</option>
            {HELP_KINDS.map((k) => (
              <option key={k} value={k}>
                {k === "idea" ? "Ideas" : KIND_WORD[k]}
              </option>
            ))}
          </select>
          <select aria-label="From" className="box-input px-2" value={from} onChange={(e) => setFrom(e.target.value as From)}>
            <option value="all">From everyone</option>
            <option value="student">Students</option>
            <option value="teacher">Teachers</option>
            <option value="observer">Observers</option>
            <option value="office">School office</option>
          </select>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
          <section ref={list} aria-label={STATUS_WORD[tab]} tabIndex={-1} className={`panel overflow-hidden outline-none ${phoneList}`} data-testid="help-list">
            {shown.length === 0 ? (
              <p className="px-4 py-4 text-sm text-slate-600">{notes.length === 0 ? "Nobody has sent anything yet." : "Nothing here."}</p>
            ) : (
              <ul className="divide-y divide-slate-200 text-sm">
                {shown.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      aria-pressed={n === current}
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 ${n === current ? "lg:bg-gray lg:shadow-[inset_4px_0_0_var(--color-greenline)]" : ""}`}
                      onClick={() => setOpenId(n.id)}
                    >
                      <span className="pt-0.5 text-navy">
                        <HelpKindIcon kind={n.kind} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold break-words text-slate-900">{oneLine(n.body, 160)}</span>
                        <span className="mt-0.5 block text-slate-600">{[KIND_WORD[n.kind], `${n.from}, ${ROLE_WORD[n.role]}`, n.pageTitle].filter(Boolean).join(" · ")}</span>
                        <span className="block text-slate-600">
                          <PostedAt at={n.sentAt} />
                        </span>
                      </span>
                      {n.same.length > 0 && <HelpTag>{n.same.length + 1} people</HelpTag>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {current && (
            <div className={`lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto ${picked ? "" : "max-lg:hidden"}`}>
              <button
                type="button"
                className="mb-2 inline-flex min-h-8 items-center text-sm font-medium text-slate-600 hover:underline lg:hidden"
                onClick={() => {
                  setOpenId(null);
                  requestAnimationFrame(() => list.current?.focus());
                }}
              >
                ← Problems and ideas
              </button>
              {/* What's typed is about this one, as it is now. */}
              <Detail
                key={`${current.id}:${current.status}:${current.reply}`}
                ref={detail}
                note={current}
                others={notes.filter((n) => n.id !== current.id)}
                onGone={() => {
                  setOpenId(null);
                  list.current?.focus();
                }}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3">
    <dt className="text-slate-600">{name}</dt>
    <dd className="break-words text-slate-900">{children}</dd>
  </div>
);

function Detail({ note: n, others, onGone, ref }: { note: HelpNote; others: HelpNote[]; onGone: () => void; ref: React.Ref<HTMLElement> }) {
  const id = useId();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [to, setTo] = useState(n.status);
  const [reply, setReply] = useState(n.reply);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [seeSame, setSeeSame] = useState(false);
  const [sameAs, setSameAs] = useState("");
  const [picture, setPicture] = useState<string | null>(null);
  const step = nextStep(n, to, reply);

  /** Does it, says so with Undo, and goes back to the list when it has moved. */
  const act = (work: () => Promise<{ error?: string }>, message: string, undo: () => Promise<{ error?: string }>, gone: boolean) => {
    setError(null);
    start(async () => {
      const r = await work().catch(() => ({ error: LOST }));
      if (r.error) {
        setError(r.error);
        return;
      }
      newsChanged();
      if (gone) onGone();
      toast({ message, undo: () => undo().finally(newsChanged) });
    });
  };

  const join = () => {
    const main = others.find((o) => o.id === sameAs);
    if (!main) return;
    let moved: string[] = [];
    act(
      async () => {
        const r = await reach(joinHelp(n.id, main.id));
        moved = r.moved ?? [];
        return r;
      },
      `Now with “${oneLine(main.body, 50)}”.`,
      () => splitHelp(n.id, moved),
      true,
    );
  };

  const openPicture = (path: string) => {
    setError(null);
    start(async () => {
      const r = await helpPicture(path).catch(() => ({ url: undefined, error: LOST }));
      if (r.url) setPicture(r.url);
      else setError(r.error ?? LOST);
    });
  };

  return (
    <section ref={ref} className="panel overflow-hidden" aria-label="The one you opened" data-testid="help-detail">
      <header className="bar flex items-center justify-between gap-3 px-4 py-2">
        <h2 tabIndex={-1} className="text-lg font-bold outline-none">
          {KIND_WORD[n.kind]}
        </h2>
        <button
          type="button"
          className="btn btn-small btn-plain"
          onClick={() =>
            navigator.clipboard.writeText(forClaude(n)).then(
              () => setCopied("yes"),
              () => setCopied("no"),
            )
          }
        >
          {copied === "yes" ? "Copied" : "Copy for Claude"}
        </button>
      </header>
      <div className="space-y-4 px-4 py-4 text-sm">
        <p role="status" className={copied ? "text-slate-700" : "sr-only"}>
          {copied === "yes" && "Copied, without who sent it or the picture. A name typed in the message is still there, so check it before you paste."}
          {copied === "no" && "Your browser didn’t allow copying. Select the words and copy them yourself."}
        </p>
        <p className="text-base break-words whitespace-pre-line text-slate-900">“{n.body}”</p>
        <dl className="space-y-1">
          <Fact name="From">
            {n.from}, {ROLE_WORD[n.role]}
            {n.studentView && " (in student view)"}
          </Fact>
          <Fact name="Page">
            {/^\/(?!\/)/.test(n.pagePath) ? (
              <Link href={n.pagePath} prefetch={false} className={homeLink}>
                {n.pageTitle || n.pagePath}
              </Link>
            ) : (
              n.pageTitle || "Not known"
            )}
          </Fact>
          <Fact name="Using">{[n.browser, n.screen].filter(Boolean).join(", ") || "Not known"}</Fact>
          <Fact name="Sent">
            <PostedAt at={n.sentAt} />
          </Fact>
        </dl>
        {n.same.length > 0 && (
          <div>
            <p className="flex flex-wrap items-center gap-x-3">
              <span>
                {n.same.length} {n.same.length === 1 ? "other person" : "other people"} said the same
              </span>
              <button type="button" className={`min-h-8 ${homeLink}`} aria-expanded={seeSame} onClick={() => setSeeSame(!seeSame)}>
                {seeSame ? "Hide them" : "See them"}
              </button>
            </p>
            {seeSame && (
              <ul className="mt-2 space-y-3 border-l-2 border-itemline pl-3">
                {n.same.map((o) => (
                  <li key={o.id}>
                    <p className="break-words whitespace-pre-line text-slate-900">“{o.body}”</p>
                    <p className="text-slate-600">
                      {o.from}, {ROLE_WORD[o.role]} · <PostedAt at={o.sentAt} />
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {o.picture && (
                        <button type="button" className="btn btn-small btn-plain" disabled={pending} onClick={() => openPicture(o.picture!)}>
                          Open the picture
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-small btn-plain"
                        disabled={pending}
                        onClick={() =>
                          act(
                            () => splitHelp(o.id, []),
                            "On its own again.",
                            () => joinHelp(o.id, n.id),
                            false,
                          )
                        }
                      >
                        Not the same
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {n.picture && (
          <p className="flex items-center gap-3 rounded-lg border border-itemline px-3 py-2">
            <span className="flex-1">They added a picture.</span>
            <button type="button" className="btn btn-small btn-plain" disabled={pending} onClick={() => openPicture(n.picture!)}>
              Open it
            </button>
          </p>
        )}
        <div className="border-t border-itemline pt-4">
          <p id={`${id}-next`} className="mb-1.5 font-semibold text-slate-900">
            What happens next
          </p>
          <div className="segments" role="group" aria-labelledby={`${id}-next`}>
            {HELP_STATUSES.map((s) => (
              <button key={s} type="button" className="segment" aria-pressed={s === to} onClick={() => setTo(s)}>
                {STATUS_WORD[s]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-reply`} className="font-semibold text-slate-900">
            Message to {callName(n)}
            {to !== "wont" && " (optional)"}
          </label>
          <textarea
            id={`${id}-reply`}
            rows={2}
            maxLength={REPLY_MOST}
            className="box-input mt-1 block w-full resize-y px-3 py-2"
            placeholder={to === "wont" ? "Say why, kindly" : "They see this with the change"}
            aria-describedby={step.missing === "reason" ? `${id}-why` : undefined}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          {step.missing === "reason" && (
            <p id={`${id}-why`} className="mt-1 text-slate-700">
              Say why, so they know you read it.
            </p>
          )}
        </div>
        {error && (
          <p role="alert" className="text-red-800">
            {error}
          </p>
        )}
        <button
          type="button"
          className="btn btn-main"
          disabled={!step.ready || pending}
          aria-busy={pending}
          onClick={() =>
            act(
              () => setHelpStatus(n.id, to, reply),
              doneText(n, to, reply),
              () => undoHelpStatus(n.id),
              to !== n.status,
            )
          }
        >
          {step.label}
        </button>
        <div className="border-t border-itemline pt-3" data-testid="pass-on">
          {n.passedAt ? (
            <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span>{n.staffDoneAt ? "STEMwise staff marked this done." : "STEMwise staff have this."}</span>
              {!n.staffDoneAt && (
                <button type="button" className="btn btn-small btn-plain" disabled={pending} onClick={() => act(() => passHelpOn(n.id, false), "Taken back from STEMwise staff.", () => passHelpOn(n.id, true), false)}>
                  Take it back
                </button>
              )}
            </p>
          ) : (
            <>
              <button type="button" className="btn btn-plain" disabled={pending} onClick={() => act(() => passHelpOn(n.id, true), "Sent to STEMwise staff.", () => passHelpOn(n.id, false), false)}>
                Send to STEMwise staff
              </button>
              <p className="mt-1 text-slate-600">For something only STEMwise can fix. They see the message, but not the name or the picture.</p>
            </>
          )}
        </div>
        {others.length > 0 && (
          <div className="border-t border-itemline pt-3">
            <label htmlFor={`${id}-same`} className="text-slate-900">
              Same as another one?
            </label>
            <div className="mt-1 flex items-center gap-2">
              <select id={`${id}-same`} className="box-input min-w-0 flex-1 px-2" value={sameAs} onChange={(e) => setSameAs(e.target.value)}>
                <option value="">Choose one</option>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {`${STATUS_WORD[o.status]}: ${oneLine(o.body, 70)}`}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-plain" disabled={!sameAs || pending} onClick={join}>
                Put together
              </button>
            </div>
          </div>
        )}
      </div>
      {picture && (
        <PopUp title="The picture they added" size="wide" testId="help-picture-open" onClose={() => setPicture(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private link that lasts ten minutes */}
          <img src={picture} alt={`What ${callName(n)} saw`} className="block w-full rounded-lg border border-itemline" />
        </PopUp>
      )}
    </section>
  );
}
