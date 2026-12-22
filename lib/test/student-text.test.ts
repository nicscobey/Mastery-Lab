import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { STUDENT_TEXT } from "@/lib/student-text";

const dir = join(process.cwd(), "supabase", "migrations");

/** Every "<c>_html" column the migrations add or create a table with, as "t.c". */
function htmlColumns(): Set<string> {
  const out = new Set<string>();
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql"))) {
    const sql = readFileSync(join(dir, f), "utf8");
    for (const m of sql.matchAll(/alter table (?:if exists )?public\.([a-z_]+)([^;]*);/gi)) {
      for (const c of m[2].matchAll(/add column (?:if not exists )?([a-z_]+_html)\b/gi)) out.add(`${m[1]}.${c[1]}`);
    }
    // New tables too: "create table public.<t> ( … <c>_html text … )".
    for (const m of sql.matchAll(/create table (?:if not exists )?public\.([a-z_]+)\s*\(([\s\S]*?)\n\);/gi)) {
      for (const c of m[2].matchAll(/^\s*([a-z_]+_html)\s/gim)) out.add(`${m[1]}.${c[1]}`);
    }
  }
  return out;
}

test("every rich text column in the database is listed with its editor level", () => {
  const listed = new Set(STUDENT_TEXT.filter((t) => t.rich).map((t) => `${t.table}.${t.column}`));
  const found = htmlColumns();
  for (const c of found) assert.ok(listed.has(c), `${c} is missing from lib/student-text.ts`);
  for (const c of listed) assert.ok(found.has(c), `${c} is listed but no migration adds it`);
});

test("rich text is at a level the editor has, and plain text says why", () => {
  for (const t of STUDENT_TEXT) {
    if (t.rich) assert.ok(["short", "question", "full"].includes(t.rich), t.column);
    else assert.ok(t.why.length > 10, `${t.table}.${t.column} needs a reason to stay plain`);
  }
});

test("choices are Short; question text, passages and explanations are Question; instructions are Full", () => {
  for (const t of STUDENT_TEXT) {
    if (t.column === "body_html" && t.table.endsWith("choices")) assert.equal(t.rich, "short");
    if (t.table === "resources") assert.equal(t.rich, "full");
    if (t.table === "question_passages") assert.equal(t.rich, "question");
    if (t.column === "prompt_html" || t.column === "explanation_html") assert.equal(t.rich, "question");
    if (t.column === "instructions_html") assert.equal(t.rich, "full");
  }
});
