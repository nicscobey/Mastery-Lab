// A small, made-up Canvas course export ("Kitchen Science") for tests: laid out
// as Canvas lays out a real one, with none of anyone's content in it.

import { crc32, deflateRawSync, deflateSync } from "node:zlib";

export type ZipFile = { name: string; data: string | Uint8Array; /** Claims this size instead of the real one. */ claim?: number };

const bytes = (data: string | Uint8Array) => (typeof data === "string" ? new TextEncoder().encode(data) : data);

/** A .zip as Canvas writes it: compressed, or stored for pictures. */
export function zip(files: ZipFile[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const raw = bytes(f.data);
    const packed = deflateRawSync(raw);
    const name = bytes(f.name);
    const fields = (v: DataView, o: number) => {
      v.setUint16(o, 0x0800, true);
      v.setUint16(o + 2, 8, true);
      v.setUint32(o + 8, crc32(raw), true);
      v.setUint32(o + 12, packed.byteLength, true);
      v.setUint32(o + 16, f.claim ?? raw.byteLength, true);
      v.setUint16(o + 20, name.byteLength, true);
    };
    const local = new Uint8Array(30 + name.byteLength);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    fields(l, 6);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.byteLength);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    fields(c, 8);
    c.setUint32(42, at, true);
    central.set(name, 46);
    parts.push(local, packed);
    directory.push(central);
    at += local.byteLength + packed.byteLength;
  }
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, directory.reduce((n, d) => n + d.byteLength, 0), true);
  e.setUint32(16, at, true);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}

/** A real one-colour PNG, made here so no picture file is checked in. */
export function png(width: number, height: number, rgb: [number, number, number] = [40, 120, 200]): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]),
  );
}

export const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
const html = (text: string) => `<material><mattext texttype="text/html">${xml(text)}</mattext></material>`;
const field = (label: string, entry: string) => `<qtimetadatafield><fieldlabel>${label}</fieldlabel><fieldentry>${xml(entry)}</fieldentry></qtimetadatafield>`;

type Made = {
  type?: string;
  choices?: string[];
  right?: number | number[];
  why?: string;
  points?: number;
  /** About a passage: true for "passage1", or the stimulus's ident. */
  passage?: boolean | string;
  /** A Numerical question's right-answer rules: what goes inside each <conditionvar> (see `numberRule`). */
  rules?: string[];
  /** Choice questions: what goes inside each full-marks <conditionvar>, given the question's id (its choices are `${id}c0`, `${id}c1`…). */
  answerRules?: (id: string) => string[];
  /** Feedback for each choice, in order ("" for none), and for a right answer. */
  said?: string[];
  well?: string;
};
let made = 0;

/** One Canvas question, as HTML. Multiple choice unless `type` says otherwise; the first choice is right. */
export function item(prompt: string, { type = "multiple_choice_question", choices = ["Right", "Wrong A", "Wrong B", "Wrong C"], right = 0, why = "", points = 1, passage = false, rules, answerRules, said = [], well = "" }: Made = {}) {
  made += 1;
  const id = `q${made}`;
  return `<item ident="${id}" title="Question"><itemmetadata><qtimetadata>${field("question_type", type)}${field("points_possible", String(points))}${field("assessment_question_identifierref", `a${id}`)}${
    passage ? field("parent_stimulus_item_ident", passage === true ? "passage1" : passage) : ""
  }</qtimetadata></itemmetadata><presentation>${html(prompt)}${
    rules
      ? `<response_str ident="response1" rcardinality="Single"><render_fib fibtype="Decimal"><response_label ident="answer1"/></render_fib></response_str>`
      : `<response_lid ident="response1"><render_choice>${choices.map((c, i) => `<response_label ident="${id}c${i}">${html(c)}</response_label>`).join("")}</render_choice></response_lid>`
  }</presentation><resprocessing><outcomes><decvar maxvalue="100" minvalue="0" varname="SCORE" vartype="Decimal"/></outcomes>${(
    rules ?? answerRules?.(id) ?? [right].flat().map((r) => `<varequal respident="response1">${id}c${r}</varequal>`)
  )
    .map((r) => `<respcondition continue="No"><conditionvar>${r}</conditionvar><setvar action="Set" varname="SCORE">100</setvar></respcondition>`)
    .join("")}</resprocessing>${why ? `<itemfeedback ident="general_fb"><flow_mat>${html(why)}</flow_mat></itemfeedback>` : ""}${[...said.map((x, i) => [`${id}c${i}_fb`, x]), ["correct_fb", well]]
    .map(([ident, x]) => (x ? `<itemfeedback ident="${ident}"><flow_mat>${html(x)}</flow_mat></itemfeedback>` : ""))
    .join("")}</item>`;
}
/**
 * A Canvas Numerical answer rule, as Canvas writes each form (made up, in the
 * shapes the real export uses):
 *   exact (margin 0)  or( varequal V, and( vargte V, varlte V ) )
 *   margin ± m        or( varequal V, and( vargte V−m, varlte V+m ) )
 *   precision         or( varequal V, and( vargt V−½, varlte V+½ ) )
 *   range             and( vargte L, varlte H )
 */
export const numberRule = {
  exact: (v: string) => numberRule.margin(v, v, v),
  margin: (v: string, low: string, high: string) =>
    `<or><varequal respident="response1">${v}</varequal><and><vargte respident="response1">${low}</vargte><varlte respident="response1">${high}</varlte></and></or>`,
  precision: (v: string, low: string, high: string) =>
    `<or><varequal respident="response1">${v}</varequal><and><vargt respident="response1">${low}</vargt><varlte respident="response1">${high}</varlte></and></or>`,
  range: (low: string, high: string) => `<and><vargte respident="response1">${low}</vargte><varlte respident="response1">${high}</varlte></and>`,
};
/** A Canvas Numerical question with these right-answer rules. */
export const numerical = (prompt: string, rules: string[], extra: Made = {}) => item(prompt, { type: "numerical_question", choices: [], rules, ...extra });

/**
 * A Canvas Multiple answers question (made up, in the shape Canvas writes):
 * one full-marks rule, an <and> of every right choice and <not> every wrong
 * one. `form: "bare"` leaves out the <and> (the list straight in the rule).
 */
export const multipleAnswers = (prompt: string, choices: string[], right: number[], extra: Made & { form?: "and" | "bare" } = {}) =>
  item(prompt, {
    type: "multiple_answers_question",
    choices,
    answerRules: (id) => {
      const parts = choices
        .map((_, i) =>
          right.includes(i) ? `<varequal respident="response1">${id}c${i}</varequal>` : `<not><varequal respident="response1">${id}c${i}</varequal></not>`,
        )
        .join("");
      return [extra.form === "bare" ? parts : `<and>${parts}</and>`];
    },
    ...extra,
  });

/**
 * Canvas fill-in questions (K4), made up in the shapes Canvas writes them
 * (lib/canvas-blanks.ts explains each form). Every scoring rule gives part
 * of the points, as Canvas does.
 */
export type NqBlank =
  | { id: string; kind: "typed"; answers: string[]; scoring?: string; ignoreCase?: boolean; distance?: number }
  | { id: string; kind: "dropdown"; options: string[]; right: number };
const meta = (type: string, id: string, points: number) =>
  `<itemmetadata><qtimetadata>${field("question_type", type)}${field("points_possible", String(points))}${field("assessment_question_identifierref", `a${id}`)}</qtimetadata></itemmetadata>`;
const plain = (text: string) => `<material><mattext texttype="text/plain">${xml(text)}</mattext></material>`;
const scoring = (rules: string[], why: string) =>
  `<resprocessing><outcomes><decvar maxvalue="100" minvalue="0" varname="SCORE" vartype="Decimal"/></outcomes>${rules
    .map((r) => `<respcondition><conditionvar>${r}</conditionvar><setvar action="Add" varname="SCORE">${(100 / Math.max(1, rules.length)).toFixed(2)}</setvar></respcondition>`)
    .join("")}</resprocessing>${why ? `<itemfeedback ident="general_fb"><flow_mat>${html(why)}</flow_mat></itemfeedback>` : ""}`;

/** New Quizzes fill in multiple blanks: "[id]" in the text, one response_lid per blank. */
export function nqBlanks(prompt: string, blanks: NqBlank[], { why = "", points = 1 }: { why?: string; points?: number } = {}) {
  made += 1;
  const id = `q${made}`;
  const lids = blanks.map((b) => {
    const labels =
      b.kind === "dropdown"
        ? b.options.map((o, i) => `<response_label scoring_algorithm="Equivalence" answer_type="dropdown" ident="${b.id}-o${i}" position="${i + 1}">${plain(o)}</response_label>`)
        : b.answers.map(
            (a, i) =>
              `<response_label scoring_algorithm="${b.scoring ?? "TextEquivalence"}" answer_type="openEntry" ident="${b.id}-${i}"${b.distance !== undefined ? ` levenshtein_distance="${b.distance}"` : ""}${
                b.ignoreCase !== undefined ? ` ignore_case="${b.ignoreCase}"` : ""
              }>${plain(a)}</response_label>`,
          );
    return `<response_lid ident="response_${b.id}"><material><mattext>${xml(b.id.slice(0, 4))}</mattext></material><render_choice>${labels.join("")}</render_choice></response_lid>`;
  });
  const rules = blanks.flatMap((b) =>
    b.kind === "dropdown"
      ? [`<varequal respident="response_${b.id}">${b.id}-o${b.right}</varequal>`]
      : b.answers.map((_, i) => `<varequal respident="response_${b.id}">${b.id}-${i}</varequal>`),
  );
  return `<item ident="${id}" title="">${meta("fill_in_multiple_blanks_question", id, points)}<presentation>${html(prompt)}${lids.join("")}</presentation>${scoring(rules, why)}</item>`;
}

/** Classic fill in multiple blanks or multiple dropdowns: "[name]" in the text; labels are answers (or options). */
export function classicBlanks(
  prompt: string,
  blanks: ({ name: string; answers: string[] } | { name: string; options: string[]; right: number })[],
  { type = "fill_in_multiple_blanks_question", why = "", points = 1 }: { type?: string; why?: string; points?: number } = {},
) {
  made += 1;
  const id = `q${made}`;
  let n = 0;
  const rules: string[] = [];
  const lids = blanks.map((b) => {
    const words = "options" in b ? b.options : b.answers;
    const labels = words.map((w, i) => {
      n += 1;
      if (!("options" in b) || i === b.right) rules.push(`<varequal respident="response_${b.name}">${1000 + n}</varequal>`);
      return `<response_label ident="${1000 + n}">${plain(w)}</response_label>`;
    });
    return `<response_lid ident="response_${b.name}"><material><mattext>${xml(b.name)}</mattext></material><render_choice>${labels.join("")}</render_choice></response_lid>`;
  });
  return `<item ident="${id}" title="Question">${meta(type, id, points)}<presentation>${html(prompt)}${lids.join("")}</presentation>${scoring(rules, why)}</item>`;
}

/** Classic short answer: one blank with no marker, its answers in the scoring rules. */
export function shortAnswer(prompt: string, answers: string[], { why = "", points = 1 }: { why?: string; points?: number } = {}) {
  made += 1;
  const id = `q${made}`;
  return `<item ident="${id}" title="Question">${meta("short_answer_question", id, points)}<presentation>${html(prompt)}<response_str ident="response1" rcardinality="Single"><render_fib><response_label ident="answer1" rshuffle="No"/></render_fib></response_str></presentation>${scoring(
    answers.map((a) => `<varequal respident="response1">${xml(a)}</varequal>`),
    why,
  )}</item>`;
}

/**
 * A New Quizzes stimulus (K6): a text_only_question item that other items
 * name as their parent_stimulus_item_ident. Made up, in the shape Canvas writes.
 */
export const stimulus = (ident: string, title: string, body: string) =>
  `<item ident="${ident}" title="${xml(title)}" instructions=""><itemmetadata><qtimetadata>${field("question_type", "text_only_question")}${field("points_possible", "0")}${field(
    "assessment_question_identifierref",
    `a${ident}`,
  )}${field("calculator_type", "none")}${field("passage", "true")}</qtimetadata></itemmetadata><presentation>${html(body)}</presentation></item>`;

export const trueFalse = (prompt: string, right = true) => item(prompt, { type: "true_false_question", choices: ["True", "False"], right: right ? 0 : 1 });

export const bank = (id: string, title: string, items: string[]): ZipFile => ({
  name: `non_cc_assessments/${id}.xml.qti`,
  data: `${head}<questestinterop><objectbank ident="${id}"><qtimetadata>${field("bank_title", title)}</qtimetadata>${items.join("")}</objectbank></questestinterop>`,
});
export const pickFrom = (bankId: string, count: number, points = 1) =>
  `<section ident="g${(made += 1)}" title="Group"><selection_ordering><selection><sourcebank_ref>${bankId}</sourcebank_ref><selection_number>${count}</selection_number><selection_extension><points_per_item>${points}</points_per_item></selection_extension></selection></selection_ordering></section>`;

type Quiz = { attempts?: number; minutes?: number; code?: string; description?: string; extra?: string };
export const quiz = (id: string, title: string, parts: string[], { attempts = 1, minutes, code, description = "", extra = "" }: Quiz = {}): ZipFile[] => [
  {
    name: `${id}/assessment_meta.xml`,
    data: `${head}<quiz identifier="${id}"><title>${xml(title)}</title><description>${xml(description)}</description><allowed_attempts>${attempts}</allowed_attempts>${
      minutes ? `<time_limit>${minutes}</time_limit>` : ""
    }${code ? `<access_code>${code}</access_code>` : ""}<shuffle_answers>true</shuffle_answers><scoring_policy>keep_highest</scoring_policy>${extra}</quiz>`,
  },
  {
    name: `non_cc_assessments/${id}.xml.qti`,
    data: `${head}<questestinterop><assessment ident="${id}" title="${xml(title)}"><section ident="root_section">${parts.join("")}</section></assessment></questestinterop>`,
  },
];
const moduleXml = (id: string, position: number, title: string, items: [type: string, ref: string, title: string][]) =>
  `<module identifier="${id}"><title>${xml(title)}</title><position>${position}</position><items>${items
    .map(([type, ref, name], i) => `<item identifier="${id}i${i}"><content_type>${type}</content_type><title>${xml(name)}</title>${ref ? `<identifierref>${ref}</identifierref>` : ""}<position>${i + 1}</position></item>`)
    .join("")}</items></module>`;

const numbered = (n: number, what: string) => Array.from({ length: n }, (_, i) => item(`<p>${what}, question ${i + 1}</p>`, { why: i === 0 ? "<p>Because bread.</p>" : "" }));

type Assigned = { group?: string; points?: number; due?: string; types: string; grading?: string; /** Its rubric's id, and whether that gives the score. */ rubric?: [id: string, grading: boolean, extra?: string] };
/** An <assignment>, as Canvas writes it (in its own file, or inside a quiz's). */
export const assignmentXml = (id: string, title: string, { group, points, due, types, grading = "points", rubric }: Assigned) =>
  `<assignment identifier="${id}"><title>${xml(title)}</title>${due ? `<due_at>${due.replace(/Z$/, "")}</due_at>` : "<due_at/>"}${
    group ? `<assignment_group_identifierref>${group}</assignment_group_identifierref>` : ""
  }<workflow_state>published</workflow_state>${points === undefined ? "" : `<points_possible>${points.toFixed(1)}</points_possible>`}<grading_type>${grading}</grading_type><submission_types>${types}</submission_types><omit_from_final_grade>false</omit_from_final_grade>${
    rubric ? `<rubric_identifierref>${rubric[0]}</rubric_identifierref><rubric_use_for_grading>${rubric[1]}</rubric_use_for_grading><rubric_hide_points>false</rubric_hide_points>${rubric[2] ?? ""}` : ""
  }</assignment>`;

const groupXml = (id: string, title: string, position: number, weight: number, rules = "") =>
  `<assignmentGroup identifier="${id}"><title>${xml(title)}</title><position>${position}</position><group_weight>${weight.toFixed(1)}</group_weight>${rules}</assignmentGroup>`;

/** The grade setup's files (see madeUpCourse's `grades`). */
const gradedWork = (due: string, rubrics: boolean): ZipFile[] => [
  {
    name: "course_settings/assignment_groups.xml",
    data: `${head}<assignmentGroups>${groupXml("grp2", "Tests", 2, 60)}${groupXml("grp1", "Labs", 1, 40, "<rules><rule><drop_type>drop_lowest</drop_type><drop_count>1</drop_count></rule></rules>")}${groupXml("grp3", "Old stuff", 3, 0)}</assignmentGroups>`,
  },
  {
    name: "course_settings/late_policy.xml",
    data: `${head}<late_policy identifier="lp1"><missing_submission_deduction_enabled>true</missing_submission_deduction_enabled><missing_submission_deduction>100.0</missing_submission_deduction><late_submission_deduction_enabled>true</late_submission_deduction_enabled><late_submission_deduction>10.0</late_submission_deduction><late_submission_interval>day</late_submission_interval><late_submission_minimum_percent_enabled>true</late_submission_minimum_percent_enabled><late_submission_minimum_percent>50.0</late_submission_minimum_percent></late_policy>`,
  },
  { name: "as1/assignment_settings.xml", data: head + assignmentXml("as1", "Bake a loaf", { group: "grp1", points: 25, due, types: "online_upload", ...(rubrics ? { rubric: ["rb1", true] } : {}) }) },
  { name: "as1/bake-a-loaf.html", data: "<html><body><p>Bake it, then send a photo of the crust.</p></body></html>" },
  { name: "as2/assignment_settings.xml", data: head + assignmentXml("as2", "Crust check", { group: "grp1", points: 8, types: "on_paper", ...(rubrics ? { rubric: ["rb2", true] } : {}) }) },
  { name: "as3/assignment_settings.xml", data: head + assignmentXml("as3", "Watch the oven", { group: "grp1", points: 5, types: "external_tool" }) },
  { name: "as4/assignment_settings.xml", data: head + assignmentXml("as4", "Say hello", { points: 0, types: "not_graded", grading: "not_graded" }) },
  { name: "as5/assignment_settings.xml", data: head + assignmentXml("as5", "Wash up", { group: "grp3", points: 4, types: "on_paper", ...(rubrics ? { rubric: ["rb4", false, "<rubric_hide_score_total>true</rubric_hide_score_total>"] } : {}) }) },
];

/**
 * Passages (K6), to add to the course with `extra`:
 *   bank "Reading the label": a stimulus with a Canvas link, an equation
 *     picture, a table and a picture, and three questions (one a formula question, which can't come over);
 *     a text block with no questions.
 *   quiz "Label test" (1 try): a stimulus of its own with two questions,
 *     a text block, and one question with no passage.
 */
export function passageFiles(): ZipFile[] {
  const label =
    '<p>A cereal box says: <strong>Iron 45%</strong> of the daily value. See <a href="$CANVAS_COURSE_REFERENCE$/pages/iron">the iron page</a>' +
    ' and <a href="https://example.com/iron">a website</a>.</p>' +
    '<p>Mass: <img class="equation_image" title="m = \\rho V" src="/equation_images/m%20%3D" alt="LaTeX: m = \\rho V" data-equation-content="m = \\rho V"></p>' +
    '<table><tbody><tr><th>Food</th><th>Iron (mg)</th></tr><tr><td>Cereal</td><td>8</td></tr></tbody></table>' +
    '<p><img src="$IMS-CC-FILEBASE$/box.png" alt="A cereal box"></p>';
  // Its own question ids (q901…), whatever order it's built in: madeUpCourse
  // starts again at q1, and a repeated Canvas id is the same question to the
  // import ("already here").
  made = 900;
  return [
    bank("bank5", "Reading the label", [
      stimulus("stim1", "The cereal box", label),
      item("<p>How much iron is in the cereal?</p>", { passage: "stim1", choices: ["8 mg", "45 mg", "100 mg"] }),
      item("<p>Which food has more iron?</p>", { passage: "stim1", type: "true_false_question", choices: ["True", "False"] }),
      item("<p>Explain the label.</p>", { passage: "stim1", type: "formula_question", choices: [] }),
      stimulus("note1", "Read carefully", "<p>Read every question carefully.</p>"),
      item("<p>A question with no passage</p>"),
    ]),
    ...quiz("quiz7", "Label test", [
      stimulus("stim2", "Bread recipe", '<p>Mix 500 g flour with 300 g water.</p><p><a href="/courses/42/files/9">Recipe card</a></p>'),
      item("<p>How much flour?</p>", { passage: "stim2", choices: ["500 g", "300 g"] }),
      item("<p>How much water?</p>", { passage: "stim2", choices: ["300 g", "500 g"] }),
      stimulus("note2", "Section B", "<p>Now the last part.</p>"),
      item("<p>The last question</p>", { choices: ["Yes", "No"] }),
    ]),
  ];
}

/** Matching, as Canvas writes it: one <response_lid> for each item, each with every answer (extras too). */
export function matching(prompt: string, pairs: [item: string, answer: string][], { extra = [], points = 1 }: { extra?: string[]; points?: number } = {}) {
  made += 1;
  const id = `q${made}`;
  const answers = [...pairs.map((p) => p[1]), ...extra];
  const offered = `<render_choice>${answers.map((a, i) => `<response_label ident="${7000 + i}">${plain(a)}</response_label>`).join("")}</render_choice>`;
  const rows = pairs.map(([left], i) => `<response_lid ident="response_${i}"><material><mattext texttype="text/plain">${xml(left)}</mattext></material>${offered}</response_lid>`);
  const rules = pairs.map(
    (_, i) => `<respcondition><conditionvar><varequal respident="response_${i}">${7000 + i}</varequal></conditionvar><setvar varname="SCORE" action="Add">${(100 / pairs.length).toFixed(2)}</setvar></respcondition>`,
  );
  return `<item ident="${id}" title="Question">${meta("matching_question", id, points)}<presentation>${html(prompt)}${rows.join("")}</presentation><resprocessing><outcomes/>${rules.join("")}</resprocessing></item>`;
}

/** Ordering: one list of steps (written out of order), and one rule with the right order. */
export function ordering(prompt: string, steps: string[], [top, bottom] = ["", ""]) {
  made += 1;
  const id = `q${made}`;
  const labels = steps.map((t, i) => `<response_label ident="s${i}">${plain(t)}</response_label>`).reverse();
  const end = (position: string, text: string) => `<material position="${position}"><mattext>${xml(text)}</mattext></material>`;
  return `<item ident="${id}" title="Question">${meta("ordering_question", id, 1)}<presentation>${html(prompt)}<response_lid ident="response1" rcardinality="Ordered"><render_extension>${end("top", top)}<ims_render_object shuffle="No"><flow_label>${labels.join("")}</flow_label></ims_render_object>${end("bottom", bottom)}</render_extension></response_lid></presentation>${scoring([steps.map((_, i) => `<varequal respident="response1">s${i}</varequal>`).join("")], "")}</item>`;
}

/** Hot spot: a picture named with no file ending, and its right areas as parts of it, 0 to 1. */
export function hotSpot(prompt: string, uri: string, areas: { rarea: string; at: string }[]) {
  made += 1;
  const id = `q${made}`;
  const labels = areas.map((a, i) => `<response_label rarea="${a.rarea}" ident="${id}a${i}">${a.at}</response_label>`).join("");
  return `<item ident="${id}" title="Question">${meta("hot_spot_question", id, 1)}<presentation><response_xy ident="response1">${html(prompt)}<render_hotspot><material><matimage uri="${uri}"/></material>${labels}</render_hotspot></response_xy></presentation>${scoring([], "")}</item>`;
}

/** Essay and file upload: nothing to match, so only an <other/> rule. */
export function openAnswer(type: "essay_question" | "file_upload_question", prompt: string, { points = 1, box = "", why = "" }: { points?: number; box?: string; why?: string } = {}) {
  made += 1;
  const id = `q${made}`;
  return `<item ident="${id}" title="Question">${meta(type, id, points)}<presentation>${html(prompt)}${
    type === "essay_question" ? `<response_str ident="response1" rcardinality="Single" ${box}><render_fib><response_label ident="answer1" rshuffle="No"/></render_fib></response_str>` : ""
  }</presentation>${scoring(["<other/>"], why).replace(/<setvar[^>]*>[^<]*<\/setvar>/, "")}</item>`;
}

/**
 * The newer question types, to add to the course with `extra`:
 *   bank "Kitchen kinds": matching, ordering, hot spot, an essay, one choice.
 *   quiz "Kinds test": matching, an essay, a file upload; in LockDown Browser,
 *     with the right answers hidden, and dates set for each section.
 *   quiz "Write it" (unlimited tries): an essay only, so it isn't a practice.
 */
export function kindsFiles(): ZipFile[] {
  made = 800; // Its own question ids, as in passageFiles.
  const tools: [string, string][] = [["Whisk", "Beats eggs"], ["Oven", "Bakes bread"]];
  return [
    bank("bank6", "Kitchen kinds", [
      matching("<p>Match each tool.</p>", tools, { extra: ["Cuts onions"] }),
      ordering("<p>Put the steps in order.</p>", ["Mix", "Rise", "Bake"], ["First", "Last"]),
      hotSpot("<p>Click the oven.</p>", "$IMS-CC-FILEBASE$/Uploaded Media/7f3a", [{ rarea: "Rectangle", at: "0.1,0.2,0.4,0.6" }, { rarea: "Bounded", at: "0.5,0.5,0.9,0.5,0.7,0.9" }]),
      openAnswer("essay_question", "<p>Why does bread rise?</p>", { box: 'word_limit_enabled="true" word_limit_min="20" word_limit_max="80" spell_check="false"', why: "<p>Yeast makes gas.</p>" }),
      item("<p>Which is a tool?</p>", { choices: ["Whisk", "Flour"] }),
    ]),
    { name: "web_resources/Uploaded Media/7f3a", data: png(80, 60) },
    ...quiz("quiz8", "Kinds test", [matching("<p>Match again.</p>", tools, { points: 4 }), openAnswer("essay_question", "<p>Describe a loaf.</p>", { points: 5 }), openAnswer("file_upload_question", "<p>Add a photo of your loaf.</p>", { points: 3 })], {
      minutes: 30,
      extra: "<require_lockdown_browser>true</require_lockdown_browser><show_correct_answers>false</show_correct_answers><only_visible_to_overrides>true</only_visible_to_overrides>",
    }),
    ...quiz("quiz9", "Write it", [openAnswer("essay_question", "<p>Write about eggs.</p>")], { attempts: -1 }),
  ];
}

const STUDIO = "https://school.instructuremedia.com";
/** A Studio video in a page, as Canvas writes it: its own launch address around Studio's. */
export const studioFrame = (media: string, title?: string) =>
  `<iframe class="lti-embed"${title === undefined ? "" : ` title="${xml(title)}"`} src="$CANVAS_COURSE_REFERENCE$/external_tools/retrieve?display=borderless&amp;url=${encodeURIComponent(
    `${STUDIO}/lti/launch?custom_arc_launch_type=thumbnail_embed&custom_arc_media_id=${media}&custom_arc_start_at=0`,
  )}" width="480" height="278"></iframe>`;
export const STUDIO_MEDIA = "0a1b2c3d-1111-4222-8333-444455556666-77";
/** What madeUpCourse's `studio` adds. */
const studioFiles = (due: string): ZipFile[] => [
  {
    name: "as6/assignment_settings.xml",
    data: `${head}${assignmentXml("as6", "Watch: Whisking", { group: "grp1", points: 11, due, types: "external_tool" }).replace(
      "</assignment>",
      `<external_tool_url>${xml(`${STUDIO}/lti/launch?custom_arc_embedding_id=12-AbCdEfGh&custom_arc_launch_type=quiz_embed`)}</external_tool_url></assignment>`,
    )}`,
  },
  {
    name: "as6/watch-whisking.html",
    data: '<html><body><p>Watch the video and answer its questions.</p><ul><li><a href="https://docs.google.com/document/d/made-up/edit?a=1&amp;b=2">Blank notes</a></li></ul></body></html>',
  },
  { name: "as7/assignment_settings.xml", data: head + assignmentXml("as7", "Notes: Folding", { group: "grp1", points: 5, types: "online_upload" }) },
  {
    name: "as7/notes-folding.html",
    data: `<html><body><p>Watch the video below (or <a href="${STUDIO}/embed/99998888-1111-4222-8333-444455556666">click here</a>) and send your notes.</p><p>${studioFrame(STUDIO_MEDIA, "Folding batter.mp4")}</p></body></html>`,
  },
];

type Level = [name: string, points: number, desc?: string];
/** A rubric, as Canvas writes it. */
export const rubricXml = (id: string, title: string, rows: { name: string; about?: string; range?: boolean; extra?: string; levels: Level[] }[], extra = "") =>
  `<rubric identifier="${id}"><read_only>false</read_only><title>${xml(title)}</title><reusable>false</reusable><public>false</public><points_possible>${rows
    .reduce((n, r) => n + Math.max(0, ...r.levels.map((l) => l[1])), 0)
    .toFixed(1)}</points_possible>${extra || "<free_form_criterion_comments>false</free_form_criterion_comments>"}<criteria>${rows
    .map(
      (r, i) =>
        `<criterion><criterion_id>${id}_${i}</criterion_id><points>${Math.max(0, ...r.levels.map((l) => l[1])).toFixed(1)}</points><description>${xml(r.name)}</description><long_description>${xml(
          r.about ?? "",
        )}</long_description>${r.range ? "<criterion_use_range>true</criterion_use_range>" : ""}${r.extra ?? ""}<ratings>${r.levels
          .map(
            ([name, points, desc = ""], n) =>
              `<rating><description>${xml(name)}</description><points>${points.toFixed(1)}</points><criterion_id>${id}_${i}</criterion_id><long_description>${xml(desc)}</long_description><id>${id}_${i}_${n}</id></rating>`,
          )
          .join("")}</ratings></criterion>`,
    )
    .join("")}</criteria></rubric>`;
export const rubricsFile = (rubrics: string[]): ZipFile => ({ name: "course_settings/rubrics.xml", data: `${head}<rubrics>${rubrics.join("")}</rubrics>` });
const rubricFiles = (): ZipFile[] => {
  const loaf = (id: string) =>
    rubricXml(id, "Loaf rubric", [
      { name: "Crust", about: "<p>Look at the <strong>top</strong>.</p>", range: true, levels: [["Golden", 10, "Even all over"], ["Patchy", 6, "Some pale spots"], ["Pale", 0]] },
      { name: "Crumb", levels: [["Full Marks", 10], ["No Marks", 0]] },
      { name: "Baker's notes", levels: [["Every step", 5], ["Some steps", 3], ["None", 0]] },
    ]);
  return [
    rubricsFile([
      loaf("rb1"),
      rubricXml("rb2", "Crust rubric", [{ name: "Sound", about: "Tap it & listen", levels: [["Hollow", 10], ["Dull", 5], ["Silent", 0]] }]),
      rubricXml("rb3", "Food talk", [{ name: "Listens", levels: [["Always", 0], ["Sometimes", 0], ["Not yet", 0]] }]),
      loaf("rb4"),
    ]),
  ];
};

/** An announcement (or a discussion), as Canvas writes it: its words, and its settings. */
export const topicFiles = (id: string, title: string, body: string, { kind = "announcement", attached }: { kind?: "announcement" | "topic"; attached?: string } = {}): ZipFile[] => [
  {
    name: `${id}.xml`,
    data: `${head}<topic xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imsdt_v1p1"><title>${xml(title)}</title><text texttype="text/html">${xml(body)}</text>${
      attached ? `<attachments><attachment href="${xml(attached)}"/></attachments>` : ""
    }</topic>`,
  },
  {
    name: `${id}meta.xml`,
    data: `${head}<topicMeta identifier="${id}meta"><topic_id>${id}</topic_id><title>${xml(title)}</title><position>1</position><type>${kind}</type><discussion_type>side_comment</discussion_type><workflow_state>active</workflow_state></topicMeta>`,
  },
];
export const topicResource = (id: string) =>
  `<resource identifier="${id}" type="imsdt_xmlv1p1"><file href="${id}.xml"/><dependency identifierref="${id}meta"/></resource><resource identifier="${id}meta" type="associatedcontent/imscc_xmlv1p1/learning-application-resource" href="${id}meta.xml"><file href="${id}meta.xml"/></resource>`;
const newsResources = ["an1", "dt1", "an2"].map(topicResource);
const newsFiles = (): ZipFile[] => [
  ...topicFiles(
    "an1",
    "Welcome to the kitchen",
    '<p>Read <a href="$WIKI_REFERENCE$/pages/mixing">Mixing</a> before Monday. Your <a href="$CANVAS_COURSE_REFERENCE$/grades">grades</a> are up.</p><p><img src="$IMS-CC-FILEBASE$/Uploaded%20Media/flask.png" alt="A flask"></p><script>alert("no")</script>',
    { attached: "$IMS-CC-FILEBASE$/Handouts/recipe.pdf" },
  ),
  ...topicFiles("dt1", "Favorite bread", "<p>Which one, and why?</p>", { kind: "topic" }),
  ...topicFiles("an2", "Bring an apron & goggles", "<p>Tomorrow is <strong>lab day</strong>.</p>"),
];

/**
 * The course. Banks: Yeast (12 that can come over), Flour (4 that can, 5 that
 * can't), Sugar (3, used by no quiz), Pictures only (none can). Quizzes:
 *   Yeast practice   unlimited tries: 5 from Yeast, 2 from Flour
 *   Flour practice   unlimited tries: 4 from Flour
 *   Week 1 test      1 try, 30 minutes, access code: 2 of its own, a formula question, 3 from Yeast
 *   Egg practice     unlimited tries, only questions of its own (2)
 *   Essay day        1 try, a formula question only: nothing can come over
 *   Lost quiz        no questions in the file
 *
 * With `pages` (R5): a front page, a page with a picture, a PDF and links, a
 * handout attached to the Handouts module, a file nothing uses and a
 * syllabus.
 *
 * With `grades` (I1): weighted assignment groups (Labs 40%, dropping the
 * lowest score; Tests 60%; Old stuff 0%), a late policy, and assignments: Bake
 * a loaf (online, Labs, 25 points, due `due`), Crust check (on paper, Labs, 8),
 * Watch the oven (an outside tool, Labs), Say hello (not graded), Wash up (on
 * paper, Old stuff, 4, in Week 2). The Week 1
 * test is in Tests, 50 points, due `due`.
 *
 * With `studio` (and `grades`): two Canvas Studio videos in Week 2. Watch:
 * Whisking is one, a quiz worth 11 points, due `due`; Notes: Folding is a
 * hand-in with one in its instructions.
 *
 * With `rubrics` (and `grades`): four rubrics. Loaf rubric (25 points) scores
 * Bake a loaf; Crust rubric (10) scores Crust check, which is worth 8, and is
 * on the Week 1 test; a copy of Loaf rubric is on Wash up, for feedback, with
 * its total hidden; Food talk has no points and is on nothing.
 *
 * With `news` (and `pages`): two announcements, the older one with a picture,
 * a file, and links to a page and into Canvas; and a discussion.
 */
export function madeUpCourse({ title = "Kitchen Science", tag = "", extra = [], pages = false, grades = false, studio = false, rubrics = false, news = false, due = "2027-01-15T07:59:59Z" }: { title?: string; tag?: string; extra?: ZipFile[]; pages?: boolean; grades?: boolean; studio?: boolean; rubrics?: boolean; news?: boolean; due?: string } = {}): ZipFile[] {
  made = 0;
  const t = (id: string) => `${id}${tag}`;
  const res = (id: string, href: string) => `<resource identifier="${id}" type="webcontent" href="${href}"><file href="${href}"/></resource>`;
  return [
    {
      name: "imsmanifest.xml",
      data: `${head}<manifest identifier="m1" xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1" xmlns:lom="http://ltsc.ieee.org/xsd/imsccv1p1/LOM/resource"><resources>${[
        `<resource identifier="${t("pg1")}" type="webcontent" href="wiki_content/bread-notes.html"><file href="wiki_content/bread-notes.html"/></resource>`,
        `<resource identifier="${t("pg2")}" type="webcontent" href="wiki_content/a-page-on-its-own.html"><file href="wiki_content/a-page-on-its-own.html"/></resource>`,
        `<resource identifier="f1" type="webcontent" href="web_resources/oven.png"><file href="web_resources/oven.png"/></resource>`,
        `<resource identifier="l1" type="imswl_xmlv1p1"><file href="l1.xml"/></resource>`,
        ...(pages
          ? [
              res(t("pg0"), "wiki_content/start-here.html"),
              res(t("pg3"), "wiki_content/mixing.html"),
              res("f2", "web_resources/Uploaded Media/flask.png"),
              res("f3", "web_resources/Handouts/recipe.pdf"),
              res("f4", "web_resources/Handouts/apron.pdf"),
              res("f5", "web_resources/extra/old-notes.txt"),
            ]
          : []),
        ...(news ? newsResources : []),
      ].join("")}</resources></manifest>`,
    },
    { name: "course_settings/course_settings.xml", data: `${head}<course identifier="${t("course1")}"><title>${xml(title)}</title>${grades ? "<group_weighting_scheme>percent</group_weighting_scheme>" : ""}</course>` },
    { name: "course_settings/context.xml", data: `${head}<context_info><course_id>42</course_id><canvas_domain>school.example.com</canvas_domain></context_info>` },
    {
      name: "course_settings/module_meta.xml",
      data: `${head}<modules>${moduleXml(t("mod3"), 3, "Week 2: Eggs", [
        ["Quizzes::Quiz", t("quiz4"), "Egg practice"],
        ["Quizzes::Quiz", t("quiz5"), "Essay day"],
        ["Quizzes::Quiz", t("quiz6"), "Lost quiz"],
        ...(grades ? ([["Assignment", "as5", "Wash up"]] as [string, string, string][]) : []),
        ...(studio ? ([["Assignment", "as6", "Watch: Whisking"], ["Assignment", "as7", "Notes: Folding"]] as [string, string, string][]) : []),
        ...(pages ? ([["WikiPage", t("pg3"), "Mixing"]] as [string, string, string][]) : []),
      ])}${moduleXml(t("mod1"), 1, "Week 1: Bread & butter", [
        ["ContextModuleSubHeader", "", "Read first"],
        ["WikiPage", t("pg1"), "Bread notes"],
        ["Quizzes::Quiz", t("quiz1"), "Yeast practice"],
        ["Quizzes::Quiz", t("quiz2"), "Flour practice"],
        ["Quizzes::Quiz", t("quiz3"), "Week 1 test"],
      ])}${moduleXml(t("mod2"), 2, "Handouts", [["WikiPage", t("pg1"), "Bread notes"], ...(pages ? ([["Attachment", "f4", "Apron sheet"]] as [string, string, string][]) : [])])}</modules>`,
    },
    bank(t("bank1"), "Yeast", [...numbered(10, "Yeast"), trueFalse("<p>Yeast is alive.</p>"), item("<p>Which are gases?</p>", { choices: ["CO<sub>2</sub>", "Flour", "All of the above"] })]),
    bank(t("bank2"), "Flour", [
      ...numbered(4, "Flour"),
      item('<p>What is this?</p><img src="$IMS-CC-FILEBASE$/oven.png">'),
      item("<p>About the passage</p>", { passage: true }),
      item("<p>How many grams?</p>", { type: "numerical_question", choices: [] }),
      // More than STEMwise's 20 choices (K1): stays behind.
      item("<p>Pick one of twenty-one</p>", { choices: Array.from({ length: 21 }, (_, i) => String(i + 1)) }),
      item("<p>Two right answers</p>", { right: [0, 1] }),
    ]),
    bank(t("bank3"), "Sugar", numbered(3, "Sugar")),
    bank(t("bank4"), "Pictures only", [item('<img src="a.png">')]),
    ...quiz(t("quiz1"), "Yeast practice", [pickFrom(t("bank1"), 5), pickFrom(t("bank2"), 2)], { attempts: -1 }),
    ...quiz(t("quiz2"), "Flour practice", [pickFrom(t("bank2"), 4), pickFrom(t("bank4"), 1)], { attempts: -1 }),
    ...quiz(
      t("quiz3"),
      "Week 1 test",
      [
        item("<p>Own question 1</p>", { points: 2 }),
        item("<p>Own question 2</p>"),
        item("<p>Explain bread.</p>", { type: "formula_question", choices: [] }),
        item("<p>Read this.</p>", { type: "text_only_question", choices: [] }),
        pickFrom(t("bank1"), 3, 2),
      ],
      {
        minutes: 30,
        code: "sesame",
        description: '<p>Work <strong>alone</strong>.</p><script>alert("no")</script><img src="x" onerror="alert(1)"><p onclick="alert(2)">Good luck.</p>',
        extra: `<one_question_at_a_time>true</one_question_at_a_time><cant_go_back>true</cant_go_back>${grades ? assignmentXml("as9", "Week 1 test", { group: "grp2", points: 50, due, types: "online_quiz", ...(rubrics ? { rubric: ["rb2", false] } : {}) }) : ""}`,
      },
    ),
    ...quiz(t("quiz4"), "Egg practice", [item("<p>Egg question 1</p>"), trueFalse("<p>Eggs are round.</p>", false)], { attempts: -1 }),
    ...quiz(t("quiz5"), "Essay day", [item("<p>Explain eggs.</p>", { type: "formula_question", choices: [] })], { minutes: 20 }),
    ...quiz(t("quiz6"), "Lost quiz", [], { minutes: 20 }),
    ...(grades ? gradedWork(due, rubrics) : []),
    ...(rubrics ? rubricFiles() : []),
    ...(news ? newsFiles() : []),
    ...(studio ? studioFiles(due) : []),
    ...(grades ? [] : [{ name: "as1/assignment_settings.xml", data: `${head}<assignment identifier="as1"><title>Bake a loaf</title><submission_types>online_upload</submission_types></assignment>` }]),
    { name: "wiki_content/bread-notes.html", data: "<html><body>Notes about bread</body></html>" },
    { name: "wiki_content/a-page-on-its-own.html", data: "<html><body>Alone</body></html>" },
    { name: "web_resources/oven.png", data: new Uint8Array(50_000).fill(7) },
    { name: "l1.xml", data: `${head}<webLink><title>A site</title></webLink>` },
    ...(pages
      ? [
          {
            name: "wiki_content/start-here.html",
            data: '<html><head><title>Start here</title><meta name="front_page" content="true"></head><body><h2>Welcome to Kitchen Science</h2><p>Read the safety rules before every lab, and bring an apron.</p><p><a href="$CANVAS_COURSE_REFERENCE$/modules">Go to the modules</a></p></body></html>',
          },
          {
            name: "wiki_content/mixing.html",
            data:
              '<html><head><title>Mixing</title></head><body><h2>How to mix</h2><p>Fold gently. <img src="$IMS-CC-FILEBASE$/Uploaded%20Media/flask.png" alt="A flask"></p>' +
              '<p>Print the <a href="$IMS-CC-FILEBASE$/Handouts/recipe.pdf?canvas_download=1">recipe sheet</a>.</p>' +
              '<p>See <a href="$WIKI_REFERENCE$/pages/a-page-on-its-own">the page on its own</a>, then try <a href="$CANVAS_OBJECT_REFERENCE$/quizzes/' + t("quiz4") + '">Egg practice</a>.</p>' +
              '<p>Grades are on <a href="https://school.example.com/courses/42/grades">Canvas grades</a>. <a href="https://example.org/mixing">A mixing video</a>.</p>' +
              "<script>alert('no')</script></body></html>",
          },
          { name: "web_resources/Uploaded Media/flask.png", data: png(320, 240) },
          { name: "web_resources/Handouts/recipe.pdf", data: "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n" },
          { name: "web_resources/Handouts/apron.pdf", data: "%PDF-1.4\n2 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n" },
          { name: "web_resources/extra/old-notes.txt", data: "Old notes nobody uses." },
          { name: "course_settings/syllabus.html", data: "<html><body><h2>Kitchen Science syllabus</h2><p>Bring an apron to every lab.</p></body></html>" },
        ]
      : []),
    ...extra,
  ];
}

// ---------------------------------------------------------------------------
// U6: modules' headings and links, and home pages that are tables. All made
// up, in the shapes Canvas writes, for teachers who lay their course out in
// different ways.
// ---------------------------------------------------------------------------

/** A module item with U6's extras: its address (ExternalUrl), its cloud (published), its indent. */
export type ModuleEntry = { type: string; ref?: string; title: string; url?: string; published?: boolean; indent?: number };
const moduleXml6 = (id: string, position: number, title: string, entries: ModuleEntry[], published = true) =>
  `<module identifier="${id}"><title>${xml(title)}</title><workflow_state>${published ? "active" : "unpublished"}</workflow_state><position>${position}</position><items>${entries
    .map(
      (e, i) =>
        `<item identifier="${id}e${i}"><content_type>${e.type}</content_type><workflow_state>${e.published === false ? "unpublished" : "active"}</workflow_state><title>${xml(e.title)}</title>${
          e.ref ? `<identifierref>${e.ref}</identifierref>` : ""
        }${e.url ? `<url>${xml(e.url)}</url>` : ""}<position>${i + 1}</position><indent>${e.indent ?? 0}</indent></item>`,
    )
    .join("")}</items></module>`;

/** Links a front page writes to the table course's items. */
export const TABLE_LINKS = {
  day1: '<a href="$WIKI_REFERENCE$/pages/day-1-dough">Dough notes</a>',
  day2: '<a href="$WIKI_REFERENCE$/pages/day-2-rising">Rising notes</a>',
  day3: '<a href="$WIKI_REFERENCE$/pages/day-3-icing">Icing notes</a>',
  day4: '<a href="$WIKI_REFERENCE$/pages/day-4-layers">Layer notes</a>',
  lab: '<a href="$CANVAS_OBJECT_REFERENCE$/assignments/as-lab">Lab report</a>',
  quiz: '<a href="$CANVAS_OBJECT_REFERENCE$/quizzes/quiz-ci">Check-in</a>',
  doc: '<a href="https://docs.google.com/document/d/made-up/edit">Worksheet</a>',
  site: '<a href="https://example.org/ovens">Oven facts</a>',
  canvas: '<a href="https://school.example.com/courses/42/grades">Grades</a>',
  modules: '<a href="$CANVAS_COURSE_REFERENCE$/modules">Modules</a>',
  file: '<a href="$IMS-CC-FILEBASE$/Handouts/rubric.pdf">Rubric</a>',
};
const L = TABLE_LINKS;

/** Front pages laid out as tables (and one that's only links to modules), each made up. */
export const TABLE_FRONTS = {
  /** Date | Topic | Homework, with a header row. */
  basic:
    "<h2>Kitchen Science calendar</h2><table><thead><tr><th>Date</th><th>Topic</th><th>Homework</th></tr></thead><tbody>" +
    `<tr><td>Mon 1/5</td><td>Dough ${L.day1}</td><td>Read ${L.day2} ${L.doc}</td></tr>` +
    `<tr><td>Tue 1/6</td><td>Rising</td><td>${L.quiz} ${L.canvas}</td></tr>` +
    `<tr><td>Wed 1/7</td><td>Icing ${L.day3}</td><td>${L.lab} ${L.site}</td></tr>` +
    `<tr><td>Thu 1/8</td><td>Layers ${L.day4}</td><td>None</td></tr>` +
    "</tbody></table>",
  /** The same days, columns in another order, and no header row. */
  otherOrder:
    "<table><tbody>" +
    `<tr><td>Read ${L.day2} ${L.doc}</td><td>Dough ${L.day1}</td><td>January 5</td></tr>` +
    `<tr><td>${L.quiz}</td><td>Rising</td><td>January 6</td></tr>` +
    `<tr><td>${L.lab}</td><td>Icing ${L.day3}</td><td>January 7</td></tr>` +
    `<tr><td>None</td><td>Layers ${L.day4}</td><td>January 8</td></tr>` +
    "</tbody></table>",
  /** A row a week: "Week 1" and its days. */
  weeks:
    "<table><tr><th>Week</th><th>Dates</th><th>What we do</th></tr>" +
    `<tr><td>Week 1</td><td>Jan 5–9</td><td>Bread: ${L.day1} ${L.day2} ${L.quiz}</td></tr>` +
    `<tr><td>Week 2</td><td>1/12 - 1/16</td><td>Cake: ${L.day3} ${L.day4}</td></tr>` +
    `<tr><td>Week 3</td><td>Week of Jan 19</td><td>Lab week: ${L.lab}</td></tr>` +
    "</table>",
  /** Merged cells: a full-width row names each unit; a date covers two rows. */
  merged:
    "<table><tr><th>Day</th><th>Plan</th><th>Links</th></tr>" +
    '<tr><td colspan="3"><strong>Unit 1: Bread</strong></td></tr>' +
    `<tr><td rowspan="2">Mon 1/5</td><td>Dough</td><td>${L.day1}</td></tr>` +
    `<tr><td>Rising</td><td>${L.day2}</td></tr>` +
    '<tr><td colspan="3"><strong>Unit 2: Cake</strong></td></tr>' +
    `<tr><td>Tue 1/13</td><td>Icing</td><td>${L.day3} ${L.quiz}</td></tr>` +
    `<tr><td>Wed 1/14</td><td>Layers</td><td>${L.day4}</td></tr>` +
    '<tr><td colspan="3"><img src="$IMS-CC-FILEBASE$/divider.png" alt=""></td></tr>' +
    "</table>",
  /** Two tables with a heading each, and a third that links to nothing in the course. */
  several:
    "<p>Welcome back! Everything for the term is below.</p>" +
    `<h3>Bread</h3><table><tr><td>1/5</td><td>Dough ${L.day1}</td></tr><tr><td>1/6</td><td>Rising ${L.day2}</td></tr></table>` +
    `<h3>Cake</h3><table><tr><td>1/12</td><td>Icing ${L.day3}</td></tr><tr><td>1/13</td><td>Layers ${L.day4} ${L.file}</td></tr></table>` +
    "<h3>Supplies</h3><table><tr><td>Apron</td><td>Every lab</td></tr><tr><td>Goggles</td><td>Lab days</td></tr></table>",
  /** A table with no links at all. */
  noLinks: "<table><tr><th>Date</th><th>Topic</th></tr><tr><td>1/5</td><td>Dough</td></tr><tr><td>1/6</td><td>Rising</td></tr></table>",
  /** Only links to the modules. */
  onlyModules: `<p>${L.modules}</p>`,
};

/**
 * A course for U6: a front page (one of TABLE_FRONTS, or your own HTML), four
 * pages (day-1-dough … day-4-layers), an assignment "Lab report" and a quiz
 * "Check-in". With `modules`, two modules hold them, with a text header and
 * web links (one a Google Doc, one into Canvas, one indented), "Cake unit"
 * unpublished. `startAt`: the course's start date, which says its school year.
 */
export function tableCourse({ front, modules = false, startAt = "2025-08-20T00:00:00Z", frontPublished = true }: { front: string; modules?: boolean; startAt?: string | null; frontPublished?: boolean }): ZipFile[] {
  made = 500;
  const pages = ["day-1-dough", "day-2-rising", "day-3-icing", "day-4-layers"];
  const res = (id: string, href: string) => `<resource identifier="${id}" type="webcontent" href="${href}"><file href="${href}"/></resource>`;
  const moduleFile = modules
    ? moduleXml6("tm1", 1, "Bread unit", [
        { type: "ContextModuleSubHeader", title: "Monday" },
        { type: "WikiPage", ref: "tp1", title: "Dough notes" },
        { type: "ExternalUrl", title: "Bread video", url: "https://example.org/bread-video", indent: 1 },
        { type: "ContextModuleSubHeader", title: "Tuesday" },
        { type: "WikiPage", ref: "tp2", title: "Rising notes", published: false },
        { type: "Quizzes::Quiz", ref: "quiz-ci", title: "Check-in" },
        { type: "ExternalUrl", title: "Class notes", url: "https://docs.google.com/document/d/made-up-notes/edit" },
        { type: "ExternalUrl", title: "Grades", url: "https://school.example.com/courses/42/grades" },
      ]) +
      moduleXml6(
        "tm2",
        2,
        "Cake unit",
        [
          { type: "WikiPage", ref: "tp3", title: "Icing notes" },
          { type: "WikiPage", ref: "tp4", title: "Layer notes" },
          { type: "Assignment", ref: "as-lab", title: "Lab report" },
        ],
        false,
      )
    : "";
  return [
    {
      name: "imsmanifest.xml",
      data: `${head}<manifest identifier="tm" xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1"><resources>${[
        res("tp0", "wiki_content/home.html"),
        ...pages.map((p, i) => res(`tp${i + 1}`, `wiki_content/${p}.html`)),
        res("as-lab", "as-lab/lab-report.html"),
      ].join("")}</resources></manifest>`,
    },
    {
      name: "course_settings/course_settings.xml",
      data: `${head}<course identifier="tc1"><title>Kitchen Science by the day</title>${startAt ? `<start_at>${startAt}</start_at>` : ""}</course>`,
    },
    { name: "course_settings/context.xml", data: `${head}<context_info><course_id>42</course_id><canvas_domain>school.example.com</canvas_domain></context_info>` },
    { name: "course_settings/module_meta.xml", data: `${head}<modules>${moduleFile}</modules>` },
    {
      name: "wiki_content/home.html",
      data: `<html><head><title>Home</title><meta name="workflow_state" content="${frontPublished ? "active" : "unpublished"}"><meta name="front_page" content="true"></head><body>${front}</body></html>`,
    },
    ...pages.map((p, i) => ({ name: `wiki_content/${p}.html`, data: `<html><head><title>Day ${i + 1}</title></head><body><p>Notes for day ${i + 1}.</p></body></html>` })),
    { name: "as-lab/assignment_settings.xml", data: `${head}<assignment identifier="as-lab"><title>Lab report</title><submission_types>on_paper</submission_types><workflow_state>published</workflow_state></assignment>` },
    { name: "as-lab/lab-report.html", data: "<html><body><p>Write up the lab.</p></body></html>" },
    bank("tbank", "Check-in questions", numbered(3, "Check-in")),
    ...quiz("quiz-ci", "Check-in", [pickFrom("tbank", 2)], { attempts: -1 }),
  ];
}
