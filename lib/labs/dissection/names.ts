// A typed name, against what it should be.

/** A name in its words: no "the", "left" or "right" in front, no "muscle" or "bone" at the end. */
const wordsOf = (s: string) => {
  const w = s.toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ").filter(Boolean);
  while (["the", "left", "right"].includes(w[0])) w.shift();
  while (["muscle", "muscles", "bone", "bones"].includes(w[w.length - 1])) w.pop();
  return w;
};
const plain = (s: string) => wordsOf(s).join("");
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
/** Words a letter or two away from another word that means something else, often the opposite. One is never a misspelling of the other. */
const APART = [
  "abductor", "adductor", "flexor", "extensor", "internal", "external", "anterior", "posterior", "superior", "inferior",
  "biceps", "triceps", "quadriceps", "carpals", "tarsals", "metacarpals", "metatarsals", "coracoid", "coronoid",
  "ilium", "ileum", "medial", "lateral", "medialis", "lateralis", "radialis", "ulnaris", "radial", "ulnar",
];
/** A word that's nearer to one of those than to anything in the name. */
const isAnother = (word: string, mine: string[]) => {
  const near = (list: string[]) => Math.min(...list.map((x) => slips(word, x))), other = near(APART);
  return word.length > 4 && other <= 2 && other < near(mine);
};
/** Right, right but misspelled, or not it. A real name for another part is never "misspelled". */
export function near(typed: string, mine: string[], others: string[]): "right" | "spelling" | "wrong" {
  const t = plain(typed), names = mine.map(plain), rest = others.map(plain);
  if (!t) return "wrong";
  if (names.includes(t)) return "right";
  if (rest.includes(t)) return "wrong";
  // A short form ("ed", "abs") has no room for a slip.
  const off = Math.min(...names.filter((n) => n.length > 4).map((n) => slips(t, n) - (n.length > 6 ? 2 : 1)));
  if (off > 0) return "wrong";
  if (wordsOf(typed).some((w) => isAnother(w, mine.flatMap(wordsOf)))) return "wrong";
  // Nearer to another part's name than to this one's.
  const to = (list: string[]) => Math.min(...list.filter((n) => n.length > 4).map((n) => slips(t, n)));
  return to(rest) < to(names) ? "wrong" : "spelling";
}
