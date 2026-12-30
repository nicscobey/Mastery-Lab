// Whether an answer sent at the very end was saved after all (lib/kept-answers.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { wasKept, type KeptRow } from "../kept-answers";
import type { SittingSave } from "../test-sitting-send";

const about = { attemptId: "a", questionId: "q", flagged: false, at: "" };
const row = (r: Partial<KeptRow>): KeptRow => ({ question_id: "q", choice_id: null, choice_ids: null, typed_answer: null, typed_unit: null, blank_answers: null, given: null, ...r });
const typed = (text: string) => ({ text, html: `<p>${text}</p>` });
const kept = (sent: Record<string, unknown>, r?: KeptRow) => wasKept({ ...about, ...sent } as SittingSave, r);

test("only the very same answer was kept, not an earlier one", () => {
  assert.equal(kept({ do: "choice", choice: "x" }, row({ choice_id: "x" })), true);
  assert.equal(kept({ do: "choice", choice: "x" }, row({ choice_id: "y" })), false);
  assert.equal(kept({ do: "choice", choice: "x" }), false);
  assert.equal(kept({ do: "choice", choice: null }, row({ choice_id: "y" })), false);
  assert.equal(kept({ do: "choices", ticks: ["x", "y"] }, row({ choice_ids: ["y", "x"] })), true);
  assert.equal(kept({ do: "choices", ticks: ["x", "y"] }, row({ choice_ids: ["x"] })), false);
  assert.equal(kept({ do: "blanks", fills: ["Na", ""] }, row({ blank_answers: ["Na", ""] })), true);
  assert.equal(kept({ do: "blanks", fills: ["Na", "Cl"] }, row({ blank_answers: ["Na", ""] })), false);
  assert.equal(kept({ do: "number", typed: "0.25", unit: "mol /  L" }, row({ typed_answer: "0.25", typed_unit: "mol / L" })), true);
  assert.equal(kept({ do: "number", typed: "0.250", unit: null }, row({ typed_answer: "0.25" })), false);
  assert.equal(kept({ do: "number", typed: "0.25", unit: "M" }, row({ typed_answer: "0.25", typed_unit: "L" })), false);
  assert.equal(kept({ do: "given", given: { done: true } }, row({ given: { done: true } })), true);
  assert.equal(kept({ do: "given", given: typed("It expands.") }, row({ given: { html: "<p>It expands.</p>", text: "It expands." } })), true);
  assert.equal(kept({ do: "given", given: typed("It expands more.") }, row({ given: { html: "<p>It expands.</p>", text: "It expands." } })), false);
});
