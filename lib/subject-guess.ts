import type { SubjectId } from "@/lib/school-year";

// A new class's subject, guessed from its name as the teacher types it
// (roadmap, "Guess the subject from the class name"): "AP Bio" → Biology,
// "Honors Chem" → Chemistry. Only a suggestion: the form stops guessing once
// the teacher picks a subject, and an unknown name leaves it empty.

// Checked in order for each word, so the more particular words come first
// ("physiology" is Biology before "phys" makes it Physics).
const RULES: { subject: SubjectId; exact?: string[]; starts?: string[] }[] = [
  { subject: "biology", starts: ["physiol", "anatom", "genetic", "ecolog", "zoolog", "botan", "microbio", "biochem"] },
  { subject: "math", starts: ["geom"] },
  { subject: "earth-science", exact: ["apes", "es", "ess"], starts: ["earth", "enviro", "geolog", "geosci", "astron", "ocean", "meteor", "climate"] },
  { subject: "computer-science", exact: ["cs", "csp", "csa", "compsci", "python", "java", "coding", "robotics"], starts: ["comput", "programm"] },
  { subject: "chemistry", starts: ["chem"] },
  { subject: "biology", exact: ["life"], starts: ["bio"] },
  { subject: "physics", starts: ["phys", "mechanic"] },
  { subject: "math", exact: ["stats", "stat", "trig", "alg"], starts: ["math", "algebra", "calc", "precalc", "statistic", "trigonom", "arithmet"] },
];

/** The subject a class name points to, or null when it doesn't point to one. */
export function guessSubject(name: string): SubjectId | null {
  // Words in order; "pre-calc" and "comp sci" as written, and joined.
  const words = name.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const joined = words.map((w, i) => w + (words[i + 1] ?? ""));
  if (joined.some((w) => w === "compsci")) return "computer-science";
  for (const word of words) {
    for (const rule of RULES) {
      if (rule.exact?.includes(word) || rule.starts?.some((s) => word.startsWith(s))) return rule.subject;
    }
  }
  return null;
}
