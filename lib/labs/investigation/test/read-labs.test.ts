import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { isReadLab } from "../../read";
import { LABS } from "../../registry";

test("the labs a teacher reads are the same in the app and in the newest database function", () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const newest = readdirSync(dir)
    .sort()
    .map((f) => readFileSync(path.join(dir, f), "utf8"))
    .flatMap((sql) => [...sql.matchAll(/function private\.lab_is_read\(p_lab_id text\)[\s\S]*?p_lab_id in \(([^)]*)\)/gi)].map((m) => m[1]))
    .at(-1);
  assert.ok(newest, "no private.lab_is_read in the migrations");
  const inDatabase = [...newest.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(LABS.map((l) => l.id).filter(isReadLab).sort(), inDatabase);
});
