import { area, pts, sum, type Area, type Lost } from "../core/scoring/blocks";
import { answerInWords, askedInWords, drawPractical, gaveInWords, isRight, isTyped } from "./practical";
import type { BoneList } from "./bones";
import { stepsOf, type Region } from "./region";

// The score of a guided dissection, out of 100. Worked out on the server when
// it's handed in (lib/dissection-attempt-actions.ts), and in the page only for
// a teacher's Preview. A stored score is never worked out again, so changing
// this changes SCORING_VERSION and only new attempts.

/** The bone labs' second version follows the class's bone list. The database gives every new attempt its list, whichever version is sent. */
export const labVersionOf = (region: Region) => (region.set ? "1.1.0" : "1.0.0");
export const SCORING_VERSION = "1.0.0";
/** With a bone list, a practical can be shorter than 10 questions, and a lab can be without quick checks. */
export const scoringVersionOf = (list: BoneList | null) => (list ? "1.1.0" : SCORING_VERSION);

/** One layer, or one bone, as saved: opened (or picked up), and the choices made at its quick check, in order. */
export type LayerRow = { layer: string; opened: boolean; gave: string[] };
export type DissectionRecord = {
  attemptId: string;
  rows: readonly LayerRow[];
  /** The practical's answers, by station id. */
  answers: Readonly<Record<string, string>>;
  events: readonly { type: string; detail: Record<string, unknown> }[];
};
export type AreaId = "dissection" | "checks" | "practical";
export type Score = { total: number; outOf: 100; version: string; areas: Area<AreaId>[] };

const OUT_OF = { dissection: 20, checks: 20, practical: 60 } as const;
/** Points for each of `n` things. Each is rounded so that together they come to exactly what was lost: 11 layers of 1.8 would leave 0.2 of 20. */
const share = (outOf: number, n: number) => (i: number) => pts(pts(((i + 1) * outOf) / n) - pts((i * outOf) / n));
/** A quick check gives two tries: the second is worth half. */
export const TRIES = 2;

export function scoreAttempt(record: DissectionRecord, region: Region): Score {
  const row = (id: string) => record.rows.find((r) => r.layer === id);

  const steps = stepsOf(region), eachLayer = share(OUT_OF.dissection, steps.length);
  const dissection: Lost[] = steps.filter((l) => !row(l.id)?.opened)
    .map((l, i) => ({ why: `${l.name}: not ${region.set ? "picked up" : "peeled back"}`, points: eachLayer(i) }));

  const asked = steps.filter((l) => l.check), eachCheck = OUT_OF.checks / asked.length;
  const checks: Lost[] = asked.flatMap((l) => {
    const right = l.check!.choices[0], gave = (row(l.id)?.gave ?? []).slice(0, TRIES), at = gave.indexOf(right);
    if (at === 0) return [];
    if (at > 0) return [{ why: `"${l.check!.ask}": right on the second try`, points: pts(eachCheck / 2) }];
    return [{ why: gave.length ? `"${l.check!.ask}": the answer is "${right}"` : `"${l.check!.ask}": not answered`, points: pts(eachCheck) }];
  });

  // No quick check fits the class's list: their points go to the practical.
  const checksOutOf = asked.length ? OUT_OF.checks : 0, practicalOutOf = OUT_OF.practical + OUT_OF.checks - checksOutOf;
  const stations = drawPractical(region, record.attemptId), eachStation = share(practicalOutOf, stations.length);
  const practical = stations.flatMap((s): Omit<Lost, "points">[] => {
    const answer = record.answers[s.id];
    if (isRight(region, s, answer)) return [];
    const gave = gaveInWords(region, s, answer);
    return [{ why: `${askedInWords(region, s)}: ${gave === null ? "not answered" : `you put "${gave.replace(/\.$/, "")}"`}. ${isTyped(s.skill) ? "" : `The answer is "${answerInWords(region, s).replace(/\.$/, "")}".`}`.trim() }];
  }).map((l, i): Lost => ({ ...l, points: eachStation(i) }));

  const areas = [area("dissection", region.set ? "Bones" : "Dissection", OUT_OF.dissection, dissection), ...(checksOutOf ? [area<AreaId>("checks", "Quick checks", checksOutOf, checks)] : []), area("practical", "Lab practical", practicalOutOf, practical)];
  return { total: pts(sum(areas.map((a) => a.points))), outOf: 100, version: region.more ? "1.1.0" : SCORING_VERSION, areas };
}

/** The practice rounds finished before the practical, for the report: how many, and the best. */
export function practiceOf(events: DissectionRecord["events"]): { rounds: number; right: number; asked: number } | null {
  const rounds = events.filter((e) => e.type === "practice_finished").map((e) => ({ right: Number(e.detail.right), asked: Number(e.detail.asked) })).filter((r) => r.asked > 0 && r.right >= 0 && r.right <= r.asked);
  if (!rounds.length) return null;
  return { rounds: rounds.length, ...rounds.reduce((a, b) => (b.right / b.asked > a.right / a.asked ? b : a)) };
}
