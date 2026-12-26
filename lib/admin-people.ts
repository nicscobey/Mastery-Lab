// Admin › People: the shapes and the words (docs/admin-pages-design.md).
// Plain functions, so they're tested on their own (lib/test/admin-people.test.ts).

export const PEOPLE_KINDS = ["student", "teacher", "observer"] as const;
export type PersonKind = (typeof PEOPLE_KINDS)[number];

export type PersonRow = {
  id: string;
  name: string;
  email: string | null;
  kind: PersonKind;
  admin: boolean;
  /** Class names, or (observers) the students they follow. */
  names: string[];
  classes: number;
  students: number;
  lastHere: string | null;
  off: boolean;
};
export type PeopleCounts = Record<"all" | PersonKind, number>;

export type AdminChange = { at: string; by: string | null; kind: string; detail: { from?: string; to?: string; name?: string } };
export type Person = {
  id: string;
  name: string;
  email: string | null;
  confirmed: boolean;
  /** The admin looking at the page. */
  me: boolean;
  /** Also at another school, so one school can't change the account itself. */
  elsewhere: boolean;
  kind: PersonKind;
  isTeacher: boolean;
  isAdmin: boolean;
  lastHere: string | null;
  off: { at: string; by: string | null } | null;
  inClasses: { courseId: string; name: string; period: string; teacher: string }[];
  teaches: { courseId: string; name: string; periods: string[]; students: number }[];
  observers: { id: string; name: string; since: string }[];
  follows: { id: string; name: string; since: string }[];
  changes: AdminChange[];
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "Student", "Teacher", "Teacher and admin", "Observer". */
export function kindWord(p: { kind: PersonKind; admin: boolean; teaches?: boolean }): string {
  if (p.kind === "student") return "Student";
  if (p.kind === "observer") return "Observer";
  if (p.teaches === false) return "School admin";
  return p.admin ? "Teacher and admin" : "Teacher";
}

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** What someone has in STEMwise, on their row: "2 classes, 61 students". */
export function inStemwise(p: Pick<PersonRow, "kind" | "names" | "classes" | "students">): string {
  if (p.kind === "teacher") return p.classes === 0 ? "No classes yet" : `${plural(p.classes, "class", "classes")}, ${plural(p.students, "student")}`;
  if (p.kind === "observer") return p.names.length === 0 ? "Doesn’t follow anyone" : `Follows ${listed(p.names)}`;
  return p.names.length === 0 ? "Not in a class" : p.names.join(", ");
}

/** "Period 2, Period 3" as "2, 3"; other labels as they are. */
export function periodList(labels: string[]): string {
  return labels.map((l) => l.replace(/^period\s+(?=\S)/i, "")).join(", ");
}

/** One line of "Changes by admins". */
export function changeText(c: AdminChange): string {
  const { from, to, name } = c.detail;
  switch (c.kind) {
    case "invited":
      return "Invited as a teacher";
    case "sign_in_off":
      return "Sign-in turned off";
    case "sign_in_on":
      return "Sign-in turned back on";
    case "signed_out":
      return "Signed out everywhere";
    case "name":
      return `Name changed from ${from} to ${to}`;
    case "email":
      return `Email changed from ${from} to ${to}`;
    case "admin_on":
      return "Made an admin";
    case "admin_off":
      return "No longer an admin";
    case "observer_removed":
      return `Observer removed: ${name}`;
    default:
      return "Changed";
  }
}

/** What Turn off sign-in does, for the person it's about. */
export function turnOffSays(p: Pick<Person, "name" | "teaches" | "observers" | "follows">, first: string): string[] {
  const out = [`${first} is signed out everywhere and can’t sign back in.`];
  if (p.teaches.length > 0) return [...out, "The classes stay open for students, and nothing is deleted."];
  if (p.follows.length > 0) return [...out, `${listed(p.follows.map((f) => f.name))} ${p.follows.length === 1 ? "isn’t" : "aren’t"} affected.`];
  out.push(`${first}’s work and scores are kept, and teachers still see them.`);
  if (p.observers.length > 0) out.push(`${listed(p.observers.map((o) => o.name))}, who ${p.observers.length === 1 ? "follows" : "follow"} ${first}, can still see ${first}’s grades.`);
  return out;
}

const TITLES = /^(mr|mrs|ms|miss|mx|dr|prof|coach)\.?$/i;
/** What to call someone in a sentence: "Kim", or "Ms. Rivera" for a name with a title. */
export function calledName(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length > 1 && TITLES.test(words[0])) return `${words[0]} ${words.at(-1)}`;
  return words[0] || name;
}
