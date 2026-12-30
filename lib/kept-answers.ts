import { readGiven } from "./graded-answers";
import { readAnyPlaced } from "./placed-answers";
import type { SittingSave } from "./test-sitting-send";

// After a quiz has ended: did an answer whose reply never came get saved all
// the same? Only the very same answer counts, so a warning that it may not
// have saved goes away only when that's certain.

/** A question's answer as the database has it. */
export type KeptRow = {
  question_id: string;
  choice_id: string | null;
  choice_ids: string[] | null;
  typed_answer: string | null;
  typed_unit: string | null;
  blank_answers: string[] | null;
  given: unknown;
};

const unitText = (u: string | null | undefined) => (u ?? "").trim().replace(/\s+/g, " ");
/** The same whatever order its keys are in; a key with nothing in it is no key. */
const plain = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(plain).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.entries(v)
          .filter(([, x]) => x !== null && x !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => `${JSON.stringify(k)}:${plain(x)}`)
          .join(",")}}`
      : JSON.stringify(v ?? null);

export function wasKept(sent: SittingSave, row: KeptRow | undefined): boolean {
  switch (sent.do) {
    case "choice":
      return (row?.choice_id ?? null) === sent.choice;
    case "choices":
      return plain([...(row?.choice_ids ?? [])].sort()) === plain([...sent.ticks].sort());
    case "blanks":
      return plain(row?.blank_answers ?? []) === plain(sent.fills.some((f) => f.trim() !== "") ? sent.fills : []);
    case "number":
      return (row?.typed_answer ?? null) === sent.typed && (sent.typed === null || unitText(row?.typed_unit) === unitText(sent.unit));
    case "given":
      return plain(row?.given ?? null) === plain(readGiven(sent.given) ?? readAnyPlaced(sent.given));
  }
}
