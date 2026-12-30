import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

// A bar that stays at the top while the page scrolls under it uses the shared
// shadow (app/ui/over-page.tsx, docs/ux-principles.md §11).

/** Stays at the top, but isn't a bar the page goes under. */
const NOT_BARS: Record<string, string> = {
  "app/ui/attempt-runner.tsx": "Salty, beside the question",
  "app/ui/missed-practice.tsx": "Salty, beside the question",
};

test("every bar that stays at the top has the shared shadow", () => {
  const files = readdirSync("app", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => path.join("app", f));
  const bars = files.filter((f) => /\bsticky (?:lg:)?-?top-0\b|lg:sticky lg:-top-/.test(readFileSync(f, "utf8")));
  assert.ok(bars.length >= 10, `only ${bars.length} found`);
  const without = bars.filter((f) => !(f in NOT_BARS) && !/<OverPage\b|useOverPage\(/.test(readFileSync(f, "utf8")));
  assert.deepEqual(without, []);
});
