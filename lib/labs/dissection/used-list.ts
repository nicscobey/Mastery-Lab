// After a bone lab is added: which bone list it uses, as the database had it
// then (docs/labs/dissection-lab.md, "Adding one lab"). Someone may have
// changed it since the Add box was opened, so that's said too. Pure:
// unit-tested in test/used-list.test.ts.

/** `list` and `shown` as listSays writes them. `shown`: what the Add box said, if it said one. */
export type UsedList = { className: string; list: string; shown?: string | null };

const changed = (u: UsedList) => Boolean(u.shown) && u.shown !== u.list;

/** " It uses the class’s bone list: Extended.", to go after "Added …"; empty when nothing is known. */
export function usedListsSay(used: UsedList[]): string {
  if (used.length === 0) return "";
  if (used.length === 1) {
    const [u] = used;
    return changed(u) ? ` The class’s bone list was changed while you were adding it, so it uses ${u.list}, not ${u.shown}.` : ` It uses the class’s bone list: ${u.list}.`;
  }
  const each = used.map((u) => `${u.className}: ${u.list}${changed(u) ? ` (changed while you were adding it, not ${u.shown})` : ""}`).join("; ");
  return ` It uses each class’s bone list. ${each}.`;
}
