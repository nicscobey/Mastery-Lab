// A Canvas course's rubrics (course_settings/rubrics.xml) → STEMwise rubrics
// (lib/rubric.ts, docs/rubrics-design.md). A Canvas "criterion" is a row and
// its "ratings" are levels. Anything that doesn't fit is said in a note.

import { MAX_LEVELS, MAX_ROWS, checkRubric, spread, type Rubric, type RubricLevel, type RubricRow } from "@/lib/rubric";
import { htmlToText } from "./html-text";
import type { Note } from "./plan";
import { child, childrenNamed, textOf, type XmlNode } from "./xml";

export type CourseRubric = {
  /** Canvas's id for it. */
  id: string;
  title: string;
  /** Null: it can't come over; the notes say why. */
  rubric: Rubric | null;
  notes: Note[];
};
/** How a piece of work uses a rubric in Canvas. */
export type RubricLink = {
  id: string;
  /** The rubric gave the score. */
  grading: boolean;
  /** Its points, or only its total, were hidden from students. */
  hidePoints?: boolean;
  hideTotal?: boolean;
};

const ROW_TEXT = 1000;
const LEVEL_NAME = 60;
const yes = (node: XmlNode | undefined, name: string) => /^(true|1)$/i.test(textOf(node, name));
const cents = (n: number) => Math.round(n * 100) / 100;
const pointsOf = (node: XmlNode | undefined, name = "points") => {
  const n = Number(textOf(node, name) || "0");
  return Number.isFinite(n) ? Math.max(0, cents(n)) : 0;
};
const line = (s: string) => s.replace(/\s+/g, " ").trim();
/** Canvas's long descriptions are HTML, or text with line breaks. */
const words = (s: string) => (/<\/?[a-z][^>]*>|&[a-z#0-9]+;/i.test(s) ? htmlToText(s).text : s).replace(/\r\n?/g, "\n").trim();

/** From an <assignment>: the rubric it's scored with. */
export function readRubricLink(a: XmlNode | undefined): RubricLink | null {
  const id = textOf(a, "rubric_identifierref").slice(0, 100);
  if (!id) return null;
  return {
    id,
    grading: yes(a, "rubric_use_for_grading"),
    ...(yes(a, "rubric_hide_points") ? { hidePoints: true } : {}),
    ...(yes(a, "rubric_hide_score_total") ? { hideTotal: true } : {}),
  };
}

type Rating = { name: string; points: number; desc: string };

/**
 * Every rubric in the file. Canvas makes a copy each time a rubric is put on
 * another piece of work, so ones that say exactly the same are one here;
 * `same` leads from each copy's id to the one that's kept.
 */
export function readCanvasRubrics(root: XmlNode | undefined): { rubrics: CourseRubric[]; same: Map<string, string> } {
  const rubrics: CourseRubric[] = [];
  const same = new Map<string, string>();
  const seen = new Map<string, string>();
  for (const [n, node] of childrenNamed(root, "rubric").entries()) {
    const id = (node.attrs.identifier || `rubric-${n + 1}`).slice(0, 100);
    if (same.has(id)) continue;
    const made = { id, ...readCanvasRubric(node) };
    const key = JSON.stringify(made.rubric ?? [made.title, id]);
    const first = seen.get(key);
    same.set(id, first ?? id);
    if (first) continue;
    seen.set(key, id);
    rubrics.push(made);
  }
  rubrics.sort((a, b) => a.title.localeCompare(b.title, "en", { numeric: true }));
  return { rubrics, same };
}

export function readCanvasRubric(node: XmlNode): Omit<CourseRubric, "id"> {
  const title = line(textOf(node, "title")).slice(0, 200) || "Rubric";
  const criteria = childrenNamed(child(node, "criteria"), "criterion");
  if (criteria.length === 0) return { title, rubric: null, notes: [{ code: "rubric-empty" }] };
  // Comments written fresh for each student: Canvas shows no levels, only points.
  const freeForm = yes(node, "free_form_criterion_comments");
  let cut = 0;
  let levelsLeft = 0;
  let uncounted = 0;
  let outcomes = 0;
  const fit = (s: string, max: number) => {
    if (s.length <= max) return s;
    cut += 1;
    return `${s.slice(0, max - 1).trimEnd()}…`;
  };

  const read = criteria.map((c, i) => {
    const whole = line(textOf(c, "description"));
    const name = whole || `Row ${i + 1}`;
    if (textOf(c, "learning_outcome_identifierref") || textOf(c, "learning_outcome_external_identifier")) outcomes += 1;
    const ratings: Rating[] = childrenNamed(child(c, "ratings"), "rating")
      .map((r) => ({ name: line(textOf(r, "description")), points: pointsOf(r), desc: words(textOf(r, "long_description")) }))
      .sort((a, b) => b.points - a.points);
    return {
      title: name.length > 200 ? `${name.slice(0, 199).trimEnd()}…` : name,
      // A name too long for one keeps its words under it.
      desc: [name.length > 200 ? name : "", words(textOf(c, "long_description"))].filter(Boolean).join("\n"),
      points: pointsOf(c),
      ratings: freeForm ? [] : ratings,
      range: yes(c, "criterion_use_range"),
      ignored: yes(c, "ignore_for_scoring"),
    };
  });
  // Levels with no points anywhere: a rubric for feedback, not a score.
  const feedback = read.every((r) => r.points === 0 && r.ratings.every((x) => x.points === 0)) && read.some((r) => r.ratings.length > 1);

  const rows = read.slice(0, MAX_ROWS).map((r): RubricRow => {
    let ratings = r.ratings;
    if (ratings.length > MAX_LEVELS) {
      levelsLeft += ratings.length - MAX_LEVELS;
      ratings = [...ratings.slice(0, MAX_LEVELS - 1), ratings[ratings.length - 1]];
    }
    const top = ratings.length > 1 ? ratings[0].points : (ratings[0]?.points || r.points);
    const listed = (some: Rating[]) => some.map((x) => [x.name, x.desc].filter(Boolean).join(": ")).filter(Boolean).join("\n");
    const base = { title: r.title, levels: [] as RubricLevel[] };
    if (!feedback && (r.ignored || top <= 0)) {
      uncounted += 1;
      return { ...base, kind: "note", points: 0, desc: fit([r.desc, listed(ratings)].filter(Boolean).join("\n"), ROW_TEXT) };
    }
    if (ratings.length < 2) {
      // One level says nothing by itself: points to give, with its words kept.
      return { ...base, kind: feedback ? "note" : "points", points: feedback ? 0 : top, desc: fit([r.desc, listed(ratings)].filter(Boolean).join("\n"), ROW_TEXT) };
    }
    const even = feedback ? spread(ratings.length - 1, ratings.length, false) : null;
    return {
      ...base, kind: "levels", points: even ? even[0][0] : top, desc: fit(r.desc, ROW_TEXT),
      levels: ratings.map((x, i): RubricLevel => {
        const max = even ? even[i][0] : x.points;
        // "5 to more than 3 points" in Canvas is 4 to 5 here.
        const next = ratings[i + 1]?.points;
        const above = next === undefined ? 0 : cents(next + (Number.isInteger(next) && Number.isInteger(max) ? 1 : 0.01));
        const long = x.name.length > LEVEL_NAME;
        return {
          name: long ? `${x.name.slice(0, LEVEL_NAME - 1).trimEnd()}…` : x.name,
          min: r.range && !even ? Math.min(max, above) : max,
          max,
          desc: fit([long ? x.name : "", x.desc].filter(Boolean).join("\n"), ROW_TEXT),
        };
      }),
    };
  });

  const checked = checkRubric({
    name: title, scoring: feedback ? "feedback" : "points", order: textOf(node, "rating_order") === "ascending" ? "low" : "high",
    range: read.some((r) => r.range), rows,
  } satisfies Rubric);
  if (typeof checked === "string") return { title, rubric: null, notes: [{ code: "rubric-too-big" }] };
  const notes: Note[] = [];
  if (criteria.length > MAX_ROWS) notes.push({ code: "rubric-rows-left", count: criteria.length - MAX_ROWS });
  if (levelsLeft) notes.push({ code: "rubric-levels-left", count: levelsLeft });
  if (cut) notes.push({ code: "rubric-text-cut", count: cut });
  if (uncounted) notes.push({ code: "rubric-rows-uncounted", count: uncounted });
  if (outcomes) notes.push({ code: "rubric-outcomes", count: outcomes });
  return { title, rubric: checked, notes };
}
