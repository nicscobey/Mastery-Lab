import Link from "next/link";
import { EmptyLine, HomePanel, RowList, SeeAll, SubHead, rowLink } from "@/app/ui/home/panels";
import { DismissStudent, PutBackButton } from "@/app/ui/home/dismiss";
import { ReportedRows } from "@/app/ui/home/reported";
import { LocalTime } from "@/app/ui/local-time";
import { ToGradeCount } from "@/app/ui/to-grade-count";
import type { ReportedQuestion } from "@/lib/help";
import { HOME_LIMITS, type AttentionRow } from "@/lib/home-items";
import { needsAttentionPath } from "@/lib/paths";
import type { DismissedStudent } from "@/lib/teacher-home-data";

// "Needs attention": questions students reported, students who may need help,
// and work to check.

export const SIGNS = "Signs to look into, not proof of cheating.";

/** On Home: the first few of each group. */
export function NeedsAttention({
  rows,
  reported,
  dismissed,
  order,
}: {
  rows: AttentionRow[];
  /** Those not dismissed; null when they couldn't be read. */
  reported: ReportedQuestion[] | null;
  /** How many dismissed students and questions can be put back. */
  dismissed: number;
  order?: number;
}) {
  const asked = reported ?? [];
  const total = rows.length + asked.length;
  const help = rows.filter((r) => r.group === "help");
  const check = rows.filter((r) => r.group === "check");
  return (
    <HomePanel title="Needs attention" count={<ToGradeCount count={total} what="need attention" />} order={order} testId="needs-attention">
      {reported === null && <EmptyLine>Questions students reported couldn’t be loaded. Reload the page to try again.</EmptyLine>}
      {reported !== null && total === 0 && <EmptyLine>Nobody needs a look right now.</EmptyLine>}
      {asked.length > 0 && (
        <>
          <SubHead>Questions students reported</SubHead>
          <ReportedRows rows={asked.slice(0, HOME_LIMITS.reported)} />
          {rows.length > 0 && <div className="border-t border-itemline" />}
        </>
      )}
      {help.length > 0 && (
        <>
          <SubHead>May need help</SubHead>
          <AttentionRows rows={help.slice(0, HOME_LIMITS.help)} />
        </>
      )}
      {check.length > 0 && (
        <>
          {help.length > 0 && <div className="border-t border-itemline" />}
          <SubHead>Work to check</SubHead>
          <Signs />
          <AttentionRows rows={check.slice(0, HOME_LIMITS.check)} />
        </>
      )}
      {total > 0 ? (
        <SeeAll href={needsAttentionPath()}>See all {total}</SeeAll>
      ) : (
        dismissed > 0 && <SeeAll href={needsAttentionPath()}>See what you dismissed</SeeAll>
      )}
    </HomePanel>
  );
}

export function Signs() {
  return <p className="border-b border-slate-200 px-4 py-2 text-sm text-slate-600">{SIGNS}</p>;
}

export function AttentionRows({ rows }: { rows: AttentionRow[] }) {
  return (
    <RowList>
      {rows.map((r) => (
        <li key={r.key} className="flex items-start justify-between gap-3 px-4 py-3" data-testid="attention-row">
          <div className="min-w-0">
            <Link href={r.href} className={rowLink}>
              {r.name}
            </Link>
            <span className="block text-slate-600">{r.where}</span>
            {r.why.map((w, i) => (
              <p key={i} className="mt-0.5 text-slate-900">
                {w.map((part, n) => (typeof part === "string" ? part : <LocalTime key={n} value={part.day} weekday />))}
              </p>
            ))}
          </div>
          {r.targets.length > 0 && <DismissStudent row={r} />}
        </li>
      ))}
    </RowList>
  );
}

export function DismissedRows({ rows }: { rows: DismissedStudent[] }) {
  return (
    <RowList>
      {rows.map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3" data-testid="dismissed-row">
          <div className="min-w-0">
            <span className="font-semibold text-slate-900">{r.name}</span>
            <span className="block text-slate-600">{r.where}</span>
            <p className="mt-0.5 text-slate-900">{r.why}</p>
          </div>
          <PutBackButton id={r.id} name={r.name} />
        </li>
      ))}
    </RowList>
  );
}
