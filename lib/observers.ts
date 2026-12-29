import { parseCsv } from "@/lib/rubric-csv";

// Observer invitations (docs/observers-design.md): the shapes the office's
// page uses, the words it sends, and the check of a school's list. Pure, so
// it's tested without a page.

export type OfficeStudent = { id: string; name: string; email: string | null };

/** Who someone follows: a student with an account, or one still to sign in (their email, and the line it's on). */
export type FollowedStudent = { studentId: string | null; lineId: string | null; name: string; /** Null: nobody has said. */ relation: Relation | null };

/** Who an observer is to a student (docs/attendance-conduct-design.md). Until someone says, they see what a tutor sees. */
export type Relation = "guardian" | "tutor";
export const RELATIONS: { value: Relation; name: string; sees: string }[] = [
  { value: "guardian", name: "Parent or guardian", sees: "Sees classes, grades, what’s due, and attendance and conduct." },
  { value: "tutor", name: "Tutor or someone else", sees: "Sees classes, grades, what’s due and attendance, without reasons. Never conduct." },
];
export const isRelation = (v: unknown): v is Relation => v === "guardian" || v === "tutor";
/** What a school's list says, as one of the two; null when it's neither for sure. */
export function readRelation(typed: string): Relation | null {
  const t = typed.trim().toLowerCase();
  if (/^(tutor|someone else|tutor or someone else|other|coach|mentor)$/.test(t)) return "tutor";
  if (/^(parent|guardian|legal guardian|parents?( or |\/| \/ )guardians?|(step|foster )?(mother|father|parent)|mom|dad)$/.test(t)) return "guardian";
  return null;
}

export type OfficeObserver = {
  kind: "joined" | "invited";
  id: string;
  name: string;
  email: string | null;
  /** Joined: since when. Invited: the day of the invitation. */
  at: string;
  /** Invited only. */
  expiresAt: string | null;
  /** They joined with another address than the one invited. */
  differentEmail: boolean;
  /** The office can make them a sign-in link (nobody who is also a teacher, a student in a class, or staff). */
  canLink: boolean;
  students: FollowedStudent[];
};

export type ObserverStatus = "joined" | "check" | "waiting" | "expired";
export const STATUS_WORDS: Record<ObserverStatus, string> = { joined: "Joined", check: "Check", waiting: "Waiting", expired: "Expired" };

export function statusOf(o: OfficeObserver, now: number): ObserverStatus {
  if (o.kind === "joined") return o.differentEmail ? "check" : "joined";
  return o.expiresAt !== null && Date.parse(o.expiresAt) <= now ? "expired" : "waiting";
}

export type ObserverFilter = "all" | "joined" | "waiting" | "fix";
export function filterObservers(list: OfficeObserver[], filter: ObserverFilter, query: string, now: number): OfficeObserver[] {
  const q = query.trim().toLowerCase();
  return list.filter((o) => {
    const s = statusOf(o, now);
    const fits = filter === "all" || (filter === "fix" ? s === "check" || s === "expired" : s === filter);
    return fits && (!q || [o.name, o.email ?? "", ...o.students.map((x) => x.name)].some((t) => t.toLowerCase().includes(q)));
  });
}

// ---------------------------------------------------------------------------
// An invitation that was just made. Its code is known only now.

export type MadeInvitation = {
  id: string;
  name: string;
  email: string | null;
  code: string;
  expiresAt: string;
  students: string[];
  /** School emails of students who haven't signed in yet. */
  waiting: string[];
};
/** Someone who already had an account: the students were added to it, nothing to send. */
export type AddedToAccount = { name: string; students: string[]; waiting: string[] };

const CODE = /^[A-Z0-9]{8}$/;
/** What someone typed, as a code; null when it can't be one. */
export function readCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return CODE.test(code) ? code : null;
}
/** "K7MP 3XRT". */
export const spacedCode = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;
export const joinPath = (code: string) => `/join/${code}`;
export const signInLinkPath = (token: string) => `/sign-in-link/${token}`;
/** Where someone may go after signing in: only back to their invitation. */
export const safeJoinPath = (path: unknown): string | null => (typeof path === "string" && /^\/join(\/[A-Z0-9]{8})?$/.test(path) ? path : null);

/** A cookie set by a sign-in link that was just used: the next page may choose a new password. */
export const NEW_PASSWORD = "stemwise-new-password";
/** A cookie with the student an observer looked at last. */
export const LAST_STUDENT = "stemwise-student";

const firstOf = (name: string) => name.trim().split(/\s+/)[0] || name;
export function andNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
/** "Kim and Leo". Students who haven't signed in yet have no name here, so then it's "your students". */
export function followedNames(i: { students: string[]; waiting: string[] | number }, by: "first" | "full" = "first"): string {
  const waiting = typeof i.waiting === "number" ? i.waiting : i.waiting.length;
  if (waiting > 0 || i.students.length === 0) return i.students.length + waiting === 1 ? "your student" : "your students";
  return andNames(by === "first" ? i.students.map(firstOf) : i.students);
}

export const untilText = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric" });

export function inviteMessage(i: MadeInvitation, origin: string): string {
  return `You’re invited to follow ${followedNames(i)} in STEMwise. You can see classes, grades and what’s due. Open this link to join: ${origin}${joinPath(i.code)}. It works once, until ${untilText(i.expiresAt)}.`;
}

/** By the last word of the first student's name, as a school files its letters. */
export function byStudent(list: MadeInvitation[]): MadeInvitation[] {
  const key = (i: MadeInvitation) => {
    const full = [...i.students].sort()[0] ?? i.waiting[0] ?? "";
    const words = full.trim().split(/\s+/);
    return `${words[words.length - 1]} ${full}`.toLowerCase();
  };
  return [...list].sort((a, b) => key(a).localeCompare(key(b)) || a.name.localeCompare(b.name));
}

// A cell that a spreadsheet would run as a formula gets a quote in front.
const cell = (v: string) => {
  const safe = /^[=+\-@\t]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const lines = (rows: string[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

/** For the school's own mailing tool. */
export function invitationsCsv(list: MadeInvitation[], origin: string): string {
  return lines([
    ["Observer name", "Observer email", "Students", "Link", "Code", "Works until"],
    ...list.map((i) => [i.name, i.email ?? "", [...i.students, ...i.waiting].join("; "), `${origin}${joinPath(i.code)}`, spacedCode(i.code), untilText(i.expiresAt)]),
  ]);
}

export const exampleCsv = () =>
  lines([
    ["Student email", "Observer name", "Observer email", "Relationship"],
    ["kim.park@school.example", "Dana Park", "dana.park@mail.example", "Parent or guardian"],
    ["leo.park@school.example", "Dana Park", "dana.park@mail.example", "Parent or guardian"],
    ["kim.park@school.example", "Lee Moss", "lee.moss@mail.example", "Tutor"],
  ]);

// ---------------------------------------------------------------------------
// "Add many from a list"

export type ListRow = { line: number; studentEmail: string; name: string; email: string; /** As typed; empty when the list doesn't say. */ relationship: string };
export type Problem = "no_student_email" | "bad_student_email" | "no_student" | "no_name" | "bad_email" | "own_email" | "too_many" | "bad_relation" | "two_relations";
export type LineToFix = ListRow & { problem: Problem; /** The student the typed address is closest to. */ closest: OfficeStudent | null };
/** What to do about a line: a student picked for it, "waiting" (not signed in yet), or left out. */
export type Fix = { student: OfficeStudent } | "waiting" | "skip";
/** `relation`: null until someone says. */
export type NewInvitation = { name: string; email: string; students: string[]; waiting: string[]; relation: Relation | null };
export type CheckedList = {
  /** One for each observer. */
  invitations: NewInvitation[];
  /** Observers who already have an account: their students are added, nothing to send. */
  existing: NewInvitation[];
  /** School emails nobody has signed in with yet. */
  notYet: string[];
  toFix: LineToFix[];
  /** How many of them don't say who the observer is, and nobody has chosen. */
  unsaid: number;
};

export const MAX_LINES = 5000;
/** The database's limit for one invitation. */
export const MAX_STUDENTS = 20;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
export const isEmail = (v: string) => v.length <= 320 && EMAIL.test(v);

type Column = "studentEmail" | "name" | "email" | "relationship";
const HEADS: [Column, RegExp][] = [
  ["relationship", /relation/i],
  ["studentEmail", /^(student|child|pupil).*(e-?mail)|^student$/i],
  ["email", /^(observer|parent|guardian|contact|family|adult).*(e-?mail)|^e-?mail/i],
  ["name", /^(observer|parent|guardian|contact|family|adult|name|full name)/i],
];

/** The file's lines. Without a heading line, the columns are student email, observer name, observer email, relationship. */
export function readList(text: string): { rows: ListRow[]; problem?: undefined } | { rows?: undefined; problem: string } {
  const all = parseCsv(text);
  if (all.length === 0) return { problem: "This file is empty. Save the spreadsheet as a .csv, then choose it again." };
  const first = all[0].cells.map((c) => c.trim());
  const headed = !first.some((c) => EMAIL.test(c));
  let at: Record<Column, number> = { studentEmail: 0, name: 1, email: 2, relationship: 3 };
  if (headed) {
    const found: Partial<Record<Column, number>> = {};
    for (const [column, looks] of HEADS) {
      const i = first.findIndex((c, n) => looks.test(c) && !Object.values(found).includes(n));
      if (i >= 0) found[column] = i;
    }
    if (found.studentEmail === undefined || found.name === undefined) {
      return { problem: "The first line needs these headings: Student email, Observer name, Observer email. The example file shows how it looks." };
    }
    at = { studentEmail: found.studentEmail, name: found.name, email: found.email ?? -1, relationship: found.relationship ?? -1 };
  }
  const rows = all.slice(headed ? 1 : 0).map(({ line, cells }): ListRow => {
    const get = (c: Column) => (at[c] < 0 ? "" : (cells[at[c]] ?? "").replace(/\s+/g, " ").trim());
    return { line, studentEmail: get("studentEmail").toLowerCase(), name: get("name").slice(0, 80), email: get("email").toLowerCase(), relationship: get("relationship").slice(0, 60) };
  });
  if (rows.length === 0) return { problem: "This file has headings but no lines under them." };
  if (rows.length > MAX_LINES) return { problem: `This file has ${rows.length.toLocaleString("en-US")} lines. Split it into files of ${MAX_LINES.toLocaleString("en-US")} or fewer.` };
  return { rows };
}

/** How many letters differ, counted only up to `most`. */
export function distance(a: string, b: string, most = 3): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) now.push(Math.min(before[j] + 1, now[j - 1] + 1, before[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    if (Math.min(...now) > most) return most + 1;
    before = now;
  }
  return before[b.length];
}

/** The one student whose school email is a letter or two off; null when none is, or two are as close. */
export function closestStudent(typed: string, students: OfficeStudent[]): OfficeStudent | null {
  let best: OfficeStudent | null = null;
  let by = 3;
  let tie = false;
  for (const s of students) {
    if (!s.email) continue;
    const d = distance(typed, s.email, 2);
    if (d < by) [best, by, tie] = [s, d, false];
    else if (d === by && d <= 2) tie = true;
  }
  return tie ? null : best;
}

const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);

/**
 * What a list would make. Lines with the same observer email are one
 * invitation; a line without one stands alone. A school email with no account
 * is fine (the student hasn't signed in yet) unless it looks like a typing
 * mistake: a letter or two off someone's, or not at the school's address.
 * `said`: who the observer is, chosen for a line whose word isn't known.
 * `rest`: the same for every line that doesn't say.
 */
export function checkList(rows: ListRow[], students: OfficeStudent[], observerEmails: ReadonlySet<string>, fixes: ReadonlyMap<number, Fix> = new Map(), said: ReadonlyMap<number, Relation> = new Map(), rest: Relation | null = null): CheckedList {
  const byEmail = new Map(students.flatMap((s) => (s.email ? [[s.email, s] as const] : [])));
  const domains = new Set([...byEmail.keys()].map(domainOf));
  const people = new Map<string, NewInvitation>();
  const toFix: LineToFix[] = [];
  const notYet = new Set<string>();

  for (const row of rows) {
    const fix = fixes.get(row.line);
    if (fix === "skip") continue;
    const bad = (problem: Problem, closest: OfficeStudent | null = null) => void toFix.push({ ...row, problem, closest });
    if (!row.name) {
      bad("no_name");
      continue;
    }
    if (row.email && !isEmail(row.email)) {
      bad("bad_email");
      continue;
    }
    const student = typeof fix === "object" ? fix.student : (byEmail.get(row.studentEmail) ?? null);
    if (!student && fix !== "waiting") {
      if (!row.studentEmail) {
        bad("no_student_email");
        continue;
      }
      if (!isEmail(row.studentEmail)) {
        bad("bad_student_email", closestStudent(row.studentEmail, students));
        continue;
      }
      const closest = closestStudent(row.studentEmail, students);
      if (closest || (domains.size > 0 && !domains.has(domainOf(row.studentEmail)))) {
        bad("no_student", closest);
        continue;
      }
    }
    if (row.email && (student ? student.email === row.email : row.studentEmail === row.email)) {
      bad("own_email");
      continue;
    }
    const relation = said.get(row.line) ?? readRelation(row.relationship) ?? (row.relationship ? undefined : rest);
    if (relation === undefined) {
      bad("bad_relation");
      continue;
    }
    const key = row.email || `line ${row.line}`;
    const person = people.get(key) ?? { name: row.name, email: row.email, students: [], waiting: [], relation };
    // One invitation has one answer; the office can change it for one student afterward.
    if (relation && person.relation && person.relation !== relation) {
      bad("two_relations");
      continue;
    }
    if (relation === null) person.relation = null;
    if (person.students.length + person.waiting.length >= MAX_STUDENTS) {
      bad("too_many");
      continue;
    }
    people.set(key, person);
    if (student) {
      if (!person.students.includes(student.id)) person.students.push(student.id);
    } else {
      notYet.add(row.studentEmail);
      if (!person.waiting.includes(row.studentEmail)) person.waiting.push(row.studentEmail);
    }
  }
  const all = [...people.values()];
  return {
    invitations: all.filter((p) => !observerEmails.has(p.email)),
    existing: all.filter((p) => observerEmails.has(p.email)),
    notYet: [...notYet],
    toFix,
    unsaid: all.filter((p) => p.relation === null).length,
  };
}

export function problemText(l: LineToFix): string {
  switch (l.problem) {
    case "no_student_email":
      return "no student email";
    case "bad_student_email":
      return `“${l.studentEmail}” isn’t an email address`;
    case "no_student":
      return `no student has the email ${l.studentEmail}`;
    case "no_name":
      return "no observer name";
    case "bad_email":
      return `the observer’s email “${l.email}” isn’t an email address`;
    case "own_email":
      return "the observer’s email is the student’s own";
    case "bad_relation":
      return `“${l.relationship}” could mean a parent or guardian, or someone else`;
    case "two_relations":
      return `${l.email} is a parent or guardian on one line and someone else on another`;
    case "too_many":
      return `${l.email} already has ${MAX_STUDENTS} students in this list, the most one invitation holds`;
  }
}
