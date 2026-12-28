// A typed name, against what it should be.

/** Words after a name that change nothing: a slip in one costs nothing either. */
const EXTRA = ["muscle", "muscles", "bone", "bones"];
const swapped = (a: string, b: string) => a.length === b.length && slips(a, b) === 1 && slips(a, b, false) === 2;
/** A name in its words: no "the", "left" or "right" in front, no "muscle" or "bone" at the end. */
const wordsOf = (s: string) => {
  const w = s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  while (["the", "left", "right"].includes(w[0])) w.shift();
  while (w.length > 1 ? EXTRA.some((x) => slips(w[w.length - 1], x) <= (x.length > 4 ? 1 : 0) || swapped(w[w.length - 1], x)) : EXTRA.includes(w[0])) w.pop();
  return w;
};
const plain = (s: string) => wordsOf(s).join("");
/** How many letters are missing, extra or wrong. With `swaps`, two neighbors the wrong way round are one slip, not two. */
function slips(a: string, b: string, swaps = true) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (swaps && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
/** Words a letter or two away from another word that means something else, often the opposite. One is never a misspelling of the other. */
const APART = [
  "abductor", "adductor", "flexor", "extensor", "internal", "external", "anterior", "posterior", "superior", "inferior",
  "biceps", "triceps", "quadriceps", "carpals", "tarsals", "metacarpals", "metatarsals", "coracoid", "coronoid",
  "ilium", "ileum", "medial", "lateral", "medialis", "lateralis", "radialis", "ulnaris", "radial", "ulnar",
];
/** A word that's nearer to one of those than to anything in the name. "Medial" for "medialis" is only cut short. */
const isAnother = (word: string, mine: string[]) => {
  if (mine.some((x) => x.startsWith(word) && x.length - word.length <= 2)) return false;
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
  const off = (swaps: boolean) => Math.min(...names.filter((n) => n.length > 4).map((n) => slips(t, n, swaps) - (n.length > 6 ? 2 : 1)));
  if (off(true) > 0) return "wrong";
  if (wordsOf(typed).some((w) => isAnother(w, mine.flatMap(wordsOf)))) return "wrong";
  // Nearer to another part's name than to this one's.
  const to = (list: string[]) => Math.min(...list.filter((n) => n.length > 4).map((n) => slips(t, n)));
  // Two letters swapped, and just as near to another part's name: it could be either.
  return to(rest) < to(names) || (off(false) > 0 && to(rest) === to(names)) ? "wrong" : "spelling";
}
