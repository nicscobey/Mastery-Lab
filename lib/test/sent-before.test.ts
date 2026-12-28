import assert from "node:assert/strict";
import { test } from "node:test";
import { SENT_BEFORE, madeSince, sentBefore } from "../sent-before";

const ago = (iso: string | null) => Date.now() - Date.parse(iso!);

test("a form sent for the first time looks for nothing", () => {
  assert.equal(sentBefore(new FormData()), null);
  for (const odd of [null, undefined, "", "soon", -5, Number.NaN]) assert.equal(madeSince(odd), null);
});
test("Try again looks from a little before the first try, and no further", () => {
  const form = new FormData();
  form.set(SENT_BEFORE, "60000");
  const since = ago(sentBefore(form));
  assert.ok(since >= 60_000 && since < 75_000, String(since));
  assert.ok(ago(madeSince(1e12)) < 25 * 3_600_000);
});
