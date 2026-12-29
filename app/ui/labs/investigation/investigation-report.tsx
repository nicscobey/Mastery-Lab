import { SUB, TESTS, fewestTests, listed, saw } from "@/lib/labs/investigation/chem";
import { BUDGET, POINTS, SUBSTANCES, type Jar } from "@/lib/labs/investigation/constants";
import type { State } from "@/lib/labs/investigation/model";
import { checksToReview, missedPredictions, modelProof, pointsText, type Part, type Score } from "@/lib/labs/investigation/scoring";
import { JarPicture, Panel, PanelBody, Say } from "./bits";

// The report: at the end of the lab, and on the attempt's page for the
// student and their teacher. The points come from scoring.ts.

const ROWS: Record<Part["id"], string> = {
  predict: "Predict what a test would show",
  rule: "Rule out substances with evidence",
  name: "Name the substance",
  extra: "Extra tests",
  proof: "Explain the proof",
};

const Row = ({ title, about, points, testId }: { title: string; about: string; points: string; testId: string }) => (
  <li className="flex items-start justify-between gap-4 px-4 py-3" data-testid={testId}>
    <span>
      <span className="block font-semibold text-slate-900">{title}</span>
      <span className="block text-sm text-slate-600">{about}</span>
    </span>
    <span className="shrink-0 font-semibold tabular-nums">{points}</span>
  </li>
);

/** The points, part by part. */
export function PointsTable({ state: s, jar, score }: { state: State; jar: Jar; score: Score }) {
  const about = (p: Part) => {
    if (p.id === "name") return p.points ? `${SUB[jar.jar].formula}, ${SUB[jar.jar].name}` : "Not right the first time";
    if (p.id === "extra") return `${s.ran.length} tests used, and ${BUDGET} were free`;
    if (p.id === "proof") return "Read by your teacher";
    return p.tried ? `${p.right} of ${p.tried} right the first time` : "Not done";
  };
  return (
    <ul className="divide-y divide-slate-200">
      {score.areas.map((p) => (
        <Row
          key={p.id}
          title={ROWS[p.id]}
          about={about(p)}
          points={p.id === "extra" ? `−${pointsText(-p.points)}` : `${pointsText(p.points)} of ${p.max}`}
          testId={`report-${p.id}`}
        />
      ))}
      {!score.reading && <Row title={ROWS.proof} about={`Read by a teacher, for up to ${POINTS.proof} points`} points="Waiting" testId="report-proof" />}
    </ul>
  );
}

/** Every test, what it showed, and what it ruled out. */
export function CaseList({ state: s, jar }: { state: State; jar: Jar }) {
  return (
    <ul className="divide-y divide-slate-200">
      {s.ran.map((t, i) => {
        const out = SUBSTANCES.filter((x) => s.out[x] === t).map((x) => SUB[x].formula);
        return (
          <li key={t} className="px-4 py-3">
            <p className="font-semibold text-slate-900">
              {i + 1}. {TESTS[t].title}: {saw(t, jar)}
            </p>
            <p className="text-sm text-slate-700">{out.length ? `Ruled out ${listed(out)}` : "Ruled out nothing"}</p>
          </li>
        );
      })}
    </ul>
  );
}

export const Proof = ({ text }: { text: string }) =>
  text.trim() ? (
    <p className="text-base break-words whitespace-pre-wrap text-slate-900" data-testid="proof">
      {text}
    </p>
  ) : (
    <p className="text-base text-slate-700">Nothing was written.</p>
  );

export function InvestigationReport({
  state: s,
  jar,
  score,
  proof,
  saved = true,
  reader = "student",
}: {
  state: State;
  jar: Jar;
  score: Score;
  proof: string;
  /** False in a Preview: no teacher will read it. */ saved?: boolean;
  /** The teacher's page has the proof and the note beside this. */ reader?: "student" | "teacher";
}) {
  const missed = missedPredictions(s, jar);
  const checks = checksToReview(s);
  const fewest = fewestTests(jar.jar);
  const used = s.ran.length;
  const { formula, name } = SUB[jar.jar];
  const read = score.reading;
  const teacher = reader === "teacher";
  return (
    <div className="space-y-4" data-testid="investigation-report">
      <section className="panel flex items-center gap-4 px-4 py-4">
        <JarPicture label={formula} />
        <div>
          <p className="text-lg font-bold text-navy">{s.proven ? `Case closed: it’s ${name}` : `The jar held ${name}`}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums" data-testid="report-total">
            {pointsText(score.points)} of {score.outOf} points{!read && " so far"}
          </p>
          {!read && !teacher && (
            <p className="mt-1 text-base text-slate-700" data-testid="report-waiting">
              {saved
                ? `Your teacher still has to read your proof. It’s worth up to ${POINTS.proof} more points, and then your score goes in your grade.`
                : `In class, you’d read the proof and give it up to ${POINTS.proof} more points.`}
            </p>
          )}
        </div>
      </section>
      {read?.note && !teacher && (
        <Panel title="From your teacher" testId="teacher-note">
          <PanelBody>
            <p className="text-base break-words whitespace-pre-wrap">{read.note}</p>
          </PanelBody>
        </Panel>
      )}
      <Panel title={teacher ? "Points" : "How you did"}>
        <PointsTable state={s} jar={jar} score={score} />
      </Panel>
      {(missed.length > 0 || checks.length > 0) && (
        <Panel title={teacher ? "Missed the first time" : "Look at these again"} testId="look-again">
          <ul className="list-disc space-y-2 px-4 py-4 pl-9 text-base">
            {missed.map((m) => (
              <li key={m.title}>
                <strong>{m.title}:</strong> {m.why}
              </li>
            ))}
            {checks.map((c) => (
              <li key={c.id}>
                <strong>{c.ask}</strong> {c.how}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {!teacher && (
        <Panel title="Your proof">
          <PanelBody>
            <Proof text={proof} />
            {s.made && s.proven && (
              <div className="border-t border-slate-200 pt-3">
                <p className="text-sm font-semibold text-slate-700">One way to say it</p>
                <p className="mt-1 text-base">{modelProof(s.made, jar)}</p>
              </div>
            )}
          </PanelBody>
        </Panel>
      )}
      {used > 0 && (
        <Panel title="The whole case">
          <CaseList state={s} jar={jar} />
        </Panel>
      )}
      {s.proven && !teacher && (
        <Say kind="note">
          {fewest < used ? (
            <>
              <strong>A challenge:</strong> you used {used} tests. This jar can be solved in {fewest}. Which {fewest === 1 ? "one" : "ones"}?
            </>
          ) : (
            <>
              <strong>You used {used === 1 ? "one test" : `${used} tests`}.</strong> Nobody could solve this jar in fewer.
            </>
          )}
        </Say>
      )}
    </div>
  );
}
