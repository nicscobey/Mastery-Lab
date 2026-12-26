import Link from "next/link";
import { HomePanel, RowList, SeeAll, rowLink } from "@/app/ui/home/panels";
import { Closes, MinutesAgo } from "@/app/ui/home/times";
import { DateTile } from "@/app/ui/key-date";
import { KindIcon } from "@/app/ui/kind-tag";
import { periodNames } from "@/lib/class-overview";
import { HOME_LIMITS, isLive, type ComingItem, type DatedWork } from "@/lib/home-items";
import { COMING_UP, handInPath, labActivityPath, practicePath, testLivePath, testPath, videoPath } from "@/lib/paths";
import { shownKind } from "@/lib/lessons/kind";

const kindWord = (i: { kind: DatedWork["kind"]; lesson?: true; testKind: "quiz" | "test" | null }) =>
  ({ lesson: "Lesson", practice: "Practice", lab: "Lab", handin: "Hand-in", video: "Video", test: i.testKind === "test" ? "Test" : "Quiz" })[shownKind(i)];

/** Quizzes and tests open now, or with someone still working. */
export function HappeningNow({ work, now, order }: { work: DatedWork[]; now: number; order?: number }) {
  const live = work.filter((w) => isLive(w, now)).sort((a, b) => b.working - a.working || a.opensAt.localeCompare(b.opensAt));
  if (live.length === 0) return null;
  const more = live.slice(HOME_LIMITS.live);
  return (
    <HomePanel title="Happening now" order={order} testId="dashboard-live">
      <LiveRows work={live.slice(0, HOME_LIMITS.live)} />
      {more.length > 0 && (
        <details className="border-t border-itemline">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-brand-700 underline underline-offset-2">{more.length} more open</summary>
          <LiveRows work={more} />
        </details>
      )}
    </HomePanel>
  );
}

function LiveRows({ work }: { work: DatedWork[] }) {
  return (
    <RowList>
      {work.map((w) => (
        <li key={w.assignmentId} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3" data-testid="live-now">
          <span className="self-start pt-0.5 text-navy">
            <KindIcon kind="test" />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-base font-semibold text-slate-900">{w.title}</p>
            <p className="mt-0.5 text-slate-600">
              {w.course}, {w.period} · <Closes at={w.dueAt} />
            </p>
            <p className="mt-1 text-slate-900">
              <strong>{w.working}</strong> working · <strong>{w.done}</strong> finished · <strong>{Math.max(0, w.total - w.done - w.working)}</strong> not started
            </p>
            {w.left && (
              <p className="mt-1 font-semibold text-red-800">
                {w.left.name} left the {w.testKind ?? "quiz"} <MinutesAgo at={w.left.at} />
              </p>
            )}
          </div>
          <Link href={testLivePath(w.courseId, w.itemId, w.periodId)} className="btn btn-main max-sm:w-full" aria-label={`Open live view: ${w.title}, ${w.period}`}>
            Open live view
          </Link>
        </li>
      ))}
    </RowList>
  );
}

export function ComingUp({ items, order }: { items: ComingItem[]; order?: number }) {
  if (items.length === 0) return null;
  return (
    <HomePanel title="Coming up" order={order} testId="coming-up">
      <ComingRows items={items.slice(0, HOME_LIMITS.comingUp)} />
      {items.length > HOME_LIMITS.comingUp && <SeeAll href={COMING_UP}>See all {items.length}</SeeAll>}
    </HomePanel>
  );
}

const itemHref = (i: ComingItem) =>
  i.kind === "practice"
    ? practicePath(i.courseId, i.itemId)
    : i.kind === "lab"
      ? labActivityPath(i.courseId, i.activityId)
      : i.kind === "video"
        ? videoPath(i.courseId, i.itemId)
        : i.kind === "handin"
          ? handInPath(i.courseId, i.itemId)
          : testPath(i.courseId, i.itemId);

export function ComingRows({ items }: { items: ComingItem[] }) {
  return (
    <RowList>
      {items.map((i) => {
        const right =
          i.kind === "test" ? (
            i.questions !== null && `${i.questions} ${i.questions === 1 ? "question" : "questions"}`
          ) : i.total === 0 ? (
            "No students yet"
          ) : (
            <>
              <strong>
                {i.done} of {i.total}
              </strong>{" "}
              {i.kind === "practice" || i.kind === "video" ? "done" : "handed in"}
            </>
          );
        return (
          <li key={i.key} className="flex items-center gap-4 px-4 py-2.5" data-testid="coming-up-item">
            <DateTile at={i.at} on={null} strong={i.kind === "test"} />
            <div className="min-w-0 flex-1">
              <Link href={itemHref(i)} className={rowLink}>
                {i.title}
              </Link>
              <p className="text-slate-600">
                {kindWord(i)} · {i.course}, {periodNames(i.periods)}
                {i.varies && " · dates vary"}
              </p>
              <p className="text-slate-900 sm:hidden">{right}</p>
            </div>
            <p className="shrink-0 text-right text-slate-900 max-sm:hidden">{right}</p>
          </li>
        );
      })}
    </RowList>
  );
}
