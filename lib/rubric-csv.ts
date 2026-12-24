import { MAX_LEVELS, MAX_ROWS, newRowId, plainNumber, readSpan, type Rubric, type RubricDraft } from "@/lib/rubric";

// Rubrics as a spreadsheet, in the columns Canvas imports and exports
// (developerdocs.instructure.com, Rubrics API, "upload_template"): one line a
// row, then a name, a description and points for each level. With "Criteria
// Enable Range", a level's points are the top of its range, and the range
// goes down to the next level.

const COLUMNS = ["Rubric Name", "Criteria Name", "Criteria Description", "Criteria Enable Range"];
const LEVEL = ["Rating Name", "Rating Description", "Rating Points"];
const FULL = "Full marks";
const NONE = "No marks";

// A cell that a spreadsheet would run as a formula gets a quote in front.
const cell = (v: string) => {
  const safe = /^[=+\-@\t]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const lines = (rows: string[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export function rubricCsv(r: Rubric): string {
  const most = Math.max(3, ...r.rows.map((x) => x.levels.length));
  return lines([
    [...COLUMNS, ...Array.from({ length: most }, () => LEVEL).flat()],
    ...r.rows.map((row) => {
      const levels = row.kind === "levels" ? row.levels : row.kind === "points" ? [{ name: FULL, desc: "", min: row.points, max: row.points }, { name: NONE, desc: "", min: 0, max: 0 }] : [];
      return [r.name, row.title, row.desc, String(row.levels.some((l) => l.min !== l.max)), ...levels.flatMap((l) => [l.name, l.desc, plainNumber(l.max)])];
    }),
  ]);
}

export const blankCsv = () =>
  lines([
    [...COLUMNS, ...LEVEL, ...LEVEL, ...LEVEL],
    ["My rubric", "Data table", "Every trial of the lab", "false", "Complete", "Every trial, with units", "4", "Partly", "Some units are missing", "2", "Missing", "No data", "0"],
    ["My rubric", "Conclusion", "", "false", "Complete", "Answers the question with proof", "5", "Partly", "The proof is left out", "3", "Missing", "No conclusion", "0"],
  ]);

/** Cells with commas, quotes and line breaks inside quotes; each row with the line it starts on. */
export function parseCsv(input: string): { line: number; cells: string[] }[] {
  const s = input.replace(/^\uFEFF/, "");
  const sep = [",", ";", "\t"].map((c) => [c, s.split(/\r?\n/, 1)[0].split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: { line: number; cells: string[] }[] = [];
  let line = 1;
  let start = 1;
  let cells: string[] = [];
  let now = "";
  let quoted = false;
  const end = () => {
    cells.push(now);
    now = "";
    if (cells.some((c) => c.trim())) out.push({ line: start, cells });
    cells = [];
    start = line;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') now += c;
      else if (s[i + 1] === '"') {
        now += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !now) quoted = true;
    else if (c === sep) {
      cells.push(now);
      now = "";
    } else if (c === "\n") end();
    else if (c !== "\r") now += c;
  }
  if (now || cells.length) end();
  return out;
}

/** A level whose points can't be read: row and level in the draft, and the file's line. */
export type CsvGap = { line: number; row: number; level: number };
export type CsvRubric = { draft: RubricDraft; gaps: CsvGap[]; lines: number[] };

/** The rubrics in a file, or what's wrong with it. */
export function readRubricCsv(input: string): { rubrics: CsvRubric[]; problem?: undefined } | { rubrics?: undefined; problem: string } {
  const rows = parseCsv(input);
  const head = rows[0]?.cells.map((c) => c.trim().toLowerCase()) ?? [];
  const at = (name: string) => head.indexOf(name.toLowerCase());
  const names = head.flatMap((h, i) => (h.includes("rating name") ? [i] : []));
  const descs = head.flatMap((h, i) => (h.includes("rating description") ? [i] : []));
  const points = head.flatMap((h, i) => (h.includes("rating points") ? [i] : []));
  if (at("Criteria Name") < 0 || names.length === 0 || points.length === 0) {
    return { problem: "This file doesn’t have the columns a rubric needs. Download the blank one and fill it in, or use a rubric downloaded from Canvas." };
  }
  const found = new Map<string, CsvRubric>();
  let last = "";
  for (const { line, cells } of rows.slice(1)) {
    const get = (i: number | undefined) => (i === undefined || i < 0 ? "" : (cells[i] ?? "").trim().replace(/^'(?=[=+\-@])/, ""));
    const title = get(at("Criteria Name")).replace(/\s+/g, " ").slice(0, 200);
    const name = (get(at("Rubric Name")) || last || "Rubric").slice(0, 200);
    last = name;
    if (!title) return { problem: `Line ${line} has no name for the row (Criteria Name).` };
    let r = found.get(name);
    if (!r) found.set(name, (r = { draft: { name, scoring: "points", order: "high", range: false, rows: [] }, gaps: [], lines: [] }));
    if (r.draft.rows.length >= MAX_ROWS) return { problem: `“${name}” has more than ${MAX_ROWS} rows.` };
    const range = ["true", "1", "yes"].includes(get(at("Criteria Enable Range")).toLowerCase());
    const levels = names
      .map((n, i) => ({ name: get(n).slice(0, 60), desc: get(descs[i]).slice(0, 1000), points: get(points[i]).replace(/^(\d+),(\d+)$/, "$1.$2") }))
      .filter((l) => l.name || l.desc || l.points);
    if (levels.length > MAX_LEVELS) return { problem: `Line ${line} has more than ${MAX_LEVELS} levels.` };
    const base = { id: newRowId(), title, desc: get(at("Criteria Description")).slice(0, 1000) };
    r.lines.push(line);
    const read = levels.map((l) => readSpan(l.points));
    if (levels.length === 0) r.draft.rows.push({ ...base, kind: "note", points: "", levels: [] });
    else if ((levels.length === 2 && levels[0].name === FULL && levels[1].name === NONE && read[0] && read[0].max > 0) || (levels.length === 1 && read[0])) {
      r.draft.rows.push({ ...base, kind: "points", points: plainNumber(read[0]!.max), levels: [] });
    } else {
      r.gaps.push(...read.flatMap((p, i) => (p ? [] : [{ line, row: r.draft.rows.length, level: i }])));
      if (range && read.every((p) => p)) {
        r.draft.range = true;
        const tops = read.map((p) => p!.max);
        const whole = tops.every(Number.isInteger);
        const down = [...new Set(tops)].sort((a, b) => b - a);
        for (const [i, l] of levels.entries()) {
          const next = down[down.indexOf(tops[i]) + 1];
          const min = next === undefined ? tops[i] : Math.min(tops[i], next + (whole ? 1 : 0.01));
          l.points = min === tops[i] ? plainNumber(min) : `${plainNumber(min)} to ${plainNumber(tops[i])}`;
        }
      }
      r.draft.rows.push({ ...base, kind: "levels", points: plainNumber(Math.max(0, ...read.map((p) => p?.max ?? 0))), levels });
    }
  }
  if (found.size === 0) return { problem: "This file has no rows under its headings." };
  return { rubrics: [...found.values()] };
}
