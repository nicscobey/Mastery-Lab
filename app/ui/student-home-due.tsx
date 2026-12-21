"use client";

import { LinkedResourceLine } from "@/app/ui/linked-resources";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { CalendarFeed } from "@/app/ui/calendar-feed";
import { HomeCalendar } from "@/app/ui/student-home-calendar";
import { calendarItems } from "@/lib/home-calendar";
import { useInBrowser } from "@/app/ui/local-time";
import { hidePastDue, showOnHome } from "@/lib/student-home-actions";
import type { HomeItem, HomeTestItem, StudentHomeData } from "@/lib/student-home-data";
import {
  calendarDaysUntil,
  classColorHex,
  countdownLabel,
  dayTimeText,
  dueSummary,
  homeworkLists,
  lengthText,
  longDate,
  studyLabel,
  testSkillsText,
  tomorrowHeading,
  upcomingTests,
} from "@/lib/student-home";

// What's due next on the student's Home (docs/due-days-design.md §5). The
// lists depend on the student's own days (today, tomorrow, this week), so
// they're drawn in the browser, in its time zone.

export function StudentHomeDue({ data, children }: { data: StudentHomeData; children?: React.ReactNode }) {
  const inBrowser = useInBrowser();
  if (!inBrowser) {
    return (
      <div aria-busy="true" data-drawing="" className="space-y-8">
        <p className="mt-2 h-5 w-64 rounded bg-slate-100" />
        <div className="h-48 rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }
  return <Due data={data}>{children}</Due>;
}

const VIEW_KEY = "stemwise.home.view";

type Key = `${"practice" | "lab" | "video" | "handin"}:${string}`;
const keyOf = (i: { kind: "practice" | "lab" | "video" | "handin"; id: string }): Key => `${i.kind}:${i.id}`;

function Due({ data, children }: { data: StudentHomeData; children?: React.ReactNode }) {
  // The browser's clock when Home was drawn (a reload brings it up to date).
  const [now] = useState(() => new Date());
  // Hidden or shown here before the page reloads its data, so the click shows at once.
  const [changed, setChanged] = useState<Map<Key, boolean>>(new Map());
  const [message, setMessage] = useState<{ error?: string; text?: string } | null>(null);
  const [pending, startTransition] = useTransition();
  // List (the default) or Calendar, remembered on this device.
  const [view, setViewState] = useState<"list" | "calendar">(() => {
    try {
      return window.localStorage.getItem(VIEW_KEY) === "calendar" ? "calendar" : "list";
    } catch {
      return "list";
    }
  });
  const setView = (v: "list" | "calendar") => {
    setViewState(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private browsing: not remembered.
    }
  };
  const openFeed = useRef<(() => void) | null>(null);

  const homework = data.homework.map((h) => (changed.has(keyOf(h)) ? { ...h, hidden: changed.get(keyOf(h))! } : h));
  const lists = homeworkLists(homework, now);
  const { soon, after } = upcomingTests(data.tests, now);
  const dueNext = lists.tomorrow.length;

  const setHidden = (items: HomeItem[], hidden: boolean) => {
    setMessage(null);
    setChanged((m) => {
      const next = new Map(m);
      for (const i of items) next.set(keyOf(i), hidden);
      return next;
    });
    startTransition(async () => {
      const r = hidden
        ? await hidePastDue(items.map((i) => ({ kind: i.kind, id: i.id })))
        : await showOnHome(items[0].kind, items[0].id);
      if (r.error) {
        setChanged((m) => {
          const next = new Map(m);
          for (const i of items) next.delete(keyOf(i));
          return next;
        });
        setMessage({ error: r.error });
      } else {
        setMessage({
          text: hidden
            ? `Hidden from Home. Your teacher still sees ${items.length === 1 ? "it" : "them"} as usual.`
            : "Back on Home.",
        });
      }
    });
  };

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p className="text-slate-600" data-testid="home-summary">
          <span className="font-medium text-slate-900">{longDate(now)}</span> · {dueSummary(dueNext, lists.tomorrowDate, now)}
        </p>
        <CalendarFeed feed={data.feed} openRef={openFeed} />
      </div>

      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={`mt-4 rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-accent-50 text-accent-800"}`}
          data-testid="home-message"
        >
          {message.error ?? message.text}
        </p>
      )}

      {children && <div className="mt-6">{children}</div>}

      {data.newResults.length > 0 && <NewResults results={data.newResults} />}

      {soon.length > 0 && <TestsCard soon={soon} after={after} now={now} />}

      <section className="mt-8 rounded-xl border border-slate-200 bg-white shadow-xs" data-tour="my-assignments" data-testid="homework">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-900">My work</h2>
          <div role="group" aria-label="Show my work as" className="inline-flex rounded-lg border border-slate-300 p-0.5">
            {(["list", "calendar"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1 text-sm font-medium ${view === v ? "bg-brand-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}
                data-testid={`my-work-${v}`}
              >
                {v === "list" ? "List" : "Calendar"}
              </button>
            ))}
          </div>
        </div>

        {view === "calendar" ? (
          <HomeCalendar
            items={calendarItems(homework, data.tests, now)}
            classes={data.classes}
            now={now}
            onAddToCalendar={() => openFeed.current?.()}
          />
        ) : (
          <>

        {lists.pastDue.length > 0 && (
          <HomeworkSection
            title={`Past due · ${lists.pastDue.length}`}
            tone="red"
            testId="past-due"
            action={
              <button
                type="button"
                disabled={pending}
                onClick={() => setHidden(lists.pastDue, true)}
                className="rounded-md px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                Hide all
              </button>
            }
          >
            {lists.pastDue.map((h) => (
              <HomeworkRow key={keyOf(h)} h={h} now={now} past>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setHidden([h], true)}
                  aria-label={`Hide ${h.title}`}
                  className="rounded-md px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                >
                  Hide
                </button>
              </HomeworkRow>
            ))}
          </HomeworkSection>
        )}
        {lists.today.length > 0 && (
          <HomeworkSection title="Today" testId="due-today">
            {lists.today.map((h) => (
              <HomeworkRow key={keyOf(h)} h={h} now={now} />
            ))}
          </HomeworkSection>
        )}
        <HomeworkSection title={tomorrowHeading(lists.tomorrowDate, now)} testId="due-tomorrow">
          {lists.tomorrow.length === 0 ? (
            <li className="px-5 py-3 text-sm text-slate-500">Nothing due.</li>
          ) : (
            lists.tomorrow.map((h) => <HomeworkRow key={keyOf(h)} h={h} now={now} />)
          )}
        </HomeworkSection>
        {lists.comingUp.length > 0 && (
          <HomeworkSection title="Homework coming up" testId="coming-up">
            {lists.comingUp.map((h) => (
              <HomeworkRow key={keyOf(h)} h={h} now={now} />
            ))}
          </HomeworkSection>
        )}
        {data.homework.length === 0 && (
          <p className="px-5 py-4 text-sm text-slate-500">
            Nothing to practice yet. Homework from your teachers will appear here.
          </p>
        )}

        {(lists.doneThisWeek.length > 0 || lists.hiddenPastDue.length > 0) && (
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {lists.doneThisWeek.length > 0 && (
              <details data-testid="done-this-week">
                <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-slate-600 hover:text-slate-900">
                  Done this week ({lists.doneThisWeek.length})
                </summary>
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {lists.doneThisWeek.map((h) => (
                    <HomeworkRow key={keyOf(h)} h={h} now={now} done />
                  ))}
                </ul>
              </details>
            )}
            {lists.hiddenPastDue.length > 0 && (
              <details data-testid="hidden-past-due">
                <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-slate-600 hover:text-slate-900">
                  Hidden past due ({lists.hiddenPastDue.length})
                </summary>
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {lists.hiddenPastDue.map((h) => (
                    <HomeworkRow key={keyOf(h)} h={h} now={now} past>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => setHidden([h], false)}
                        aria-label={`Show ${h.title} on Home`}
                        className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50"
                      >
                        Show on Home
                      </button>
                    </HomeworkRow>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
          </>
        )}
      </section>
    </>
  );
}

// Quizzes and tests ------------------------------------------------------------

/** One line, only when a quiz or test result reached them in the last 3 days. No scores on Home. */
function NewResults({ results }: { results: StudentHomeData["newResults"] }) {
  return (
    <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600" data-testid="new-results">
      <span className="font-semibold text-slate-900">New results:</span>
      {results.map((r, i) => (
        <span key={r.id} className="inline-flex items-center gap-1.5" data-testid="new-result">
          <Link href={r.href} className="font-medium text-brand-700 underline-offset-2 hover:text-brand-800 hover:underline">
            {r.title}
          </Link>
          <ClassName name={r.className} color={r.color} />
          {i < results.length - 1 && <span aria-hidden="true" className="text-slate-300">·</span>}
        </span>
      ))}
    </p>
  );
}

function TestsCard({ soon, after, now }: { soon: HomeTestItem[]; after: HomeTestItem | null; now: Date }) {
  return (
    <section className="mt-8 rounded-xl border border-amber-200 bg-white shadow-xs" data-testid="home-tests">
      <h2 className="border-b border-amber-100 bg-amber-50/60 px-5 py-4 text-base font-semibold text-slate-900">
        Quizzes &amp; tests · next 3 days
      </h2>
      <ul className="divide-y divide-slate-100">
        {soon.map((t) => (
          <TestRow key={t.id} t={t} now={now} />
        ))}
      </ul>
      {after && (
        <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600" data-testid="home-tests-after">
          After that: <span className="font-medium text-slate-900">{after.title}</span> ({after.className}),{" "}
          {new Date(after.opensAt).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} (
          {calendarDaysUntil(new Date(after.opensAt), now)} days)
        </p>
      )}
    </section>
  );
}

function TestRow({ t, now }: { t: HomeTestItem; now: Date }) {
  const isOpen = t.status !== "upcoming";
  const skills = testSkillsText(t.skillsProficient, t.skillsTotal);
  const time = new Date(t.opensAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4" data-testid="home-test" data-test-id={t.id}>
      <span
        className={`inline-flex w-16 shrink-0 justify-center rounded-md px-2 py-1 text-xs font-semibold ${
          isOpen ? "bg-amber-600 text-white" : "bg-amber-100 text-amber-900"
        }`}
        data-testid="home-test-countdown"
      >
        {isOpen ? "Open" : countdownLabel(new Date(t.opensAt), now)}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-center gap-2">
          <Link href={t.href} className="font-medium text-slate-900 hover:text-brand-700">
            {t.title}
          </Link>
          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
            {t.kind === "quiz" ? "Quiz" : "Test"}
          </span>
        </p>
        <p className="mt-0.5 text-sm text-slate-500">
          <ClassName name={t.className} color={t.color} />
          {" · "}
          {t.status === "in_progress"
            ? "in progress"
            : isOpen
              ? t.closesAt
                ? `open until ${dayTimeText(t.closesAt, now)}`
                : "open now"
              : calendarDaysUntil(new Date(t.opensAt), now) === 0
                ? `opens ${time}`
                : dayTimeText(t.opensAt, now)}
          {" · "}
          {lengthText(t.minutes, t.extraMinutes)}
        </p>
        {skills && <p className="mt-0.5 text-sm text-slate-700" data-testid="home-test-skills">{skills}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {t.skillsTotal > 0 && (
          <Link
            href={t.studyHref}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            {studyLabel(t.skillsProficient, t.skillsTotal)}
          </Link>
        )}
        {isOpen && (
          <Link href={t.href} className="text-sm font-semibold text-brand-700 hover:text-brand-800">
            {t.status === "in_progress" ? "Resume" : "Start"} &rarr;
          </Link>
        )}
      </div>
      <LinkedResourceLine kind="test" resources={t.resources} />
    </li>
  );
}

// Homework -----------------------------------------------------------------------

function HomeworkSection({
  title,
  tone,
  testId,
  action,
  children,
}: {
  title: string;
  tone?: "red";
  testId: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} data-testid={testId} className="border-b border-slate-100 last:border-b-0">
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-1">
        <h3 className={`text-sm font-semibold ${tone === "red" ? "text-red-700" : "text-slate-700"}`}>{title}</h3>
        {action}
      </div>
      <ul className="divide-y divide-slate-100">{children}</ul>
    </section>
  );
}

function ClassName({ name, color }: { name: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: classColorHex(color) }} />
      {name}
    </span>
  );
}

function HomeworkRow({
  h,
  now,
  past = false,
  done = false,
  children,
}: {
  h: HomeItem;
  now: Date;
  past?: boolean;
  done?: boolean;
  children?: React.ReactNode;
}) {
  const due = h.dueAt ? dayTimeText(h.dueAt, now) : null;
  const period = h.period ? ` (${h.period})` : "";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3" data-testid="student-assignment" data-kind={h.kind}>
      <span
        className={`inline-flex w-16 shrink-0 justify-center rounded-md px-2 py-0.5 text-xs font-semibold ${
          h.kind === "lab"
            ? "bg-brand-50 text-brand-700"
            : h.kind === "video"
              ? "bg-sky-50 text-sky-700"
              : h.kind === "handin"
                ? "bg-violet-50 text-violet-800"
                : "bg-accent-50 text-accent-700"
        }`}
      >
        {h.kind === "lab" ? "Lab" : h.kind === "video" ? "Video" : h.kind === "handin" ? "Hand-in" : "Practice"}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <Link href={h.page} className="block truncate font-medium text-slate-900 hover:text-brand-700">
          {h.title}
        </Link>
        <p className="mt-0.5 text-sm text-slate-500">
          <ClassName name={h.className} color={h.color} />
          {h.graded ? " · Graded" : ""}
          {" · "}
          <span className={past ? "text-red-700" : undefined}>
            {due ? `${past ? "Was due" : "Due"} ${due}${period}` : "No due date"}
          </span>
        </p>
      </div>
      <span className="text-sm text-slate-600 tabular-nums sm:w-44">{done ? h.result : h.progress}</span>
      <span className="flex items-center gap-1">
        {!done && (
          <Link href={h.action.href} className="text-sm font-semibold text-brand-700 hover:text-brand-800">
            {past ? "Finish it" : h.action.label} &rarr;
          </Link>
        )}
        {children}
      </span>
      <LinkedResourceLine kind={h.kind} resources={h.resources} />
    </li>
  );
}
