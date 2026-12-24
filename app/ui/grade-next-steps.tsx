"use client";

import { useState } from "react";
import Link from "next/link";
import { LocalTime } from "@/app/ui/local-time";
import type { GradeWords } from "@/app/ui/my-grades";
import { pointsWord, skillsWord, type MissedLeft } from "@/lib/after-score";
import { gradeText } from "@/lib/class-grade";
import { oneDecimal } from "@/lib/letters";
import { missedPracticePath } from "@/lib/paths";
import type { StudentClassGrade } from "@/lib/student-class-grade";
import { nextSteps, type NextStep } from "@/lib/what-if";

const FIRST = 3;

/** What to do next: missing work, then the practice that helps most (skills a score cost points on too), each with what it would add. */
export function GradeNextSteps({ g, w, missed, links }: { g: StudentClassGrade; w: GradeWords; missed: MissedLeft[]; links: Record<string, string> }) {
  const [all, setAll] = useState(false);
  const steps = nextSteps(g, missed);
  if (steps.length === 0) return null;
  return (
    <section aria-labelledby="next-steps" className="order-2 panel min-w-0 overflow-hidden" data-testid="next-steps">
      <h2 id="next-steps" className="bar px-4 py-2 text-lg font-bold">
        {w.observed ? "What would help most" : "What to do next"}
      </h2>
      <ul className="divide-y divide-slate-200 text-sm">
        {(all ? steps : steps.slice(0, FIRST)).map((s) => (
          s.missed ? <MissedStep key={s.item.itemId} s={s} m={s.missed} w={w} canOpen={!!links[s.item.itemId]} /> : <Step key={s.item.itemId} s={s} w={w} href={links[s.item.itemId]} />
        ))}
      </ul>
      {steps.length > FIRST && (
        <p className="border-t border-slate-200 px-4 py-1.5 text-sm print:hidden">
          <button type="button" className="min-h-11 font-semibold text-brand-700 underline underline-offset-2" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show ${steps.length - FIRST} more`}
          </button>
        </p>
      )}
    </section>
  );
}

function Step({ s, w, href }: { s: NextStep; w: GradeWords; href: string | undefined }) {
  const missing = s.why === "missing";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-testid="next-step">
      <span className="w-16 shrink-0 text-lg font-bold tabular-nums text-accent-700">{s.gain !== null && oneDecimal(s.gain) > 0 && `+${gradeText(s.gain)}`}</span>
      <span className="min-w-0 flex-1 basis-44">
        <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">
          {s.item.kind === "handin" && missing ? "Hand in " : s.item.kind === "practice" ? "Finish " : "Do "}
          {s.item.title}
        </span>
        <span className="block text-slate-600">
          {missing ? (
            <>
              <strong className="text-red-800">Missing</strong>
              {s.item.dueAt && (
                <>
                  {" "}
                  · was due <LocalTime value={s.item.dueAt} weekday />
                </>
              )}
            </>
          ) : s.item.dueAt ? (
            <>
              Due <LocalTime value={s.item.dueAt} weekday />
            </>
          ) : (
            "No due date"
          )}
        </span>
        <span className="block text-slate-700">{whyText(s, w)}</span>
      </span>
      {href && (
        <Link href={href} className={`btn ${missing ? "btn-main" : "btn-plain"} max-sm:ml-20 print:hidden`}>
          {s.item.kind === "handin" ? "Hand in" : s.item.kind === "practice" ? "Practice" : "Open"}
          <span className="sr-only">: {s.item.title}</span>
        </Link>
      )}
    </li>
  );
}

/** "Practice what you missed" on a score. */
function MissedStep({ s, m, w, canOpen }: { s: NextStep; m: MissedLeft; w: GradeWords; canOpen: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-testid="next-step">
      {s.gain !== null ? (
        <span className="w-16 shrink-0 text-lg font-bold tabular-nums text-accent-700">+{gradeText(s.gain)}</span>
      ) : (
        <span className="w-16 shrink-0 text-sm font-bold text-navy">{skillsWord(m.left)}</span>
      )}
      <span className="min-w-0 flex-1 basis-44">
        <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">
          Practice what {w.you} missed on {s.item.title}
        </span>
        {m.points > 0 && m.until && (
          <span className="block text-slate-600">
            Points back until <LocalTime value={m.until} weekday />
          </span>
        )}
        <span className="block text-slate-700">{m.points > 0 ? `Earn back up to ${pointsWord(m.points)} on ${skillsWord(m.left)}.` : `Doesn’t change ${w.your} grade.`}</span>
      </span>
      {canOpen && (
        <Link href={missedPracticePath(s.item.itemId)} className="btn btn-plain max-sm:ml-20 print:hidden">
          Practice<span className="sr-only">: what you missed on {s.item.title}</span>
        </Link>
      )}
    </li>
  );
}

function whyText(s: NextStep, w: GradeWords): string {
  if (s.why === "practice") {
    const { done, total } = s.skills!;
    const now = `${w.observed ? "Proficient" : "You’re proficient"} in ${done} of ${total} ${total === 1 ? "skill" : "skills"}.`;
    return total === 1 ? now : `${now} The gain is for all ${total}.`;
  }
  if (s.most === null || !s.to) return w.observed ? "It can still be handed in. The teacher decides what it earns." : "You can still hand it in. Your teacher decides what it earns.";
  const to = [gradeText(s.to.overall), s.to.letter].filter(Boolean).join(", ");
  return `At ${gradeText(s.most)}${s.most < 100 ? ", the most it can earn now" : ""}, ${w.your} grade would be ${to}.`;
}
