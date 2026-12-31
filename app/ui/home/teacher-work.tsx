import Link from "next/link";
import { HomePanel, RowList, SeeAll, rowLink } from "@/app/ui/home/panels";
import { DateTile } from "@/app/ui/key-date";
import { SubmitWord } from "@/app/ui/submit-by";
import { periodNames } from "@/lib/class-overview";
import { HOME_LIMITS, type ComingItem, type DatedWork } from "@/lib/home-items";
import { COMING_UP, handInPath, labActivityPath, practicePath, testPath, videoPath } from "@/lib/paths";
import { shownKind } from "@/lib/lessons/kind";

const kindWord = (i: { kind: DatedWork["kind"]; lesson?: true; testKind: "quiz" | "test" | null }) =>
  ({ lesson: "Lesson", practice: "Practice", lab: "Lab", handin: "Hand-in", video: "Video", test: i.testKind === "test" ? "Test" : "Quiz" })[shownKind(i)];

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
          ) : i.submitBy === "class" ? null : (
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
              <SubmitWord by={i.submitBy} whole className="block text-sm text-slate-700" />
              <p className="text-slate-900 sm:hidden">{right}</p>
            </div>
            <p className="shrink-0 text-right text-slate-900 max-sm:hidden">{right}</p>
          </li>
        );
      })}
    </RowList>
  );
}
