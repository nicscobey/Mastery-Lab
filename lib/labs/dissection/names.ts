// A typed name, against what it should be.

const plain = (s: string) => s.toLowerCase().replace(/^(the|left|right)\s+/g, "").replace(/[^a-z]/g, "");
function slips(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let was = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const next = Math.min(d[j] + 1, d[j - 1] + 1, was + (a[i - 1] === b[j - 1] ? 0 : 1));
      was = d[j];
      d[j] = next;
    }
  }
  return d[b.length];
}
/** Right, right but misspelled, or not it. A real name for another part is never "misspelled". */
export function near(typed: string, mine: string[], others: string[]): "right" | "spelling" | "wrong" {
  const t = plain(typed), names = mine.map(plain);
  if (!t) return "wrong";
  if (names.includes(t)) return "right";
  if (others.map(plain).includes(t)) return "wrong";
  return names.some((n) => slips(t, n) <= (n.length > 6 ? 2 : 1)) ? "spelling" : "wrong";
}
