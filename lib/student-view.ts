// Student view (docs/student-view-design.md): the teacher uses a class as its
// Test student. The Test student's sign-in lives in its own cookies, beside
// the teacher's, and one small cookie says that student view is on. The
// server, proxy.ts and the browser all choose the sign-in here, so they can't
// disagree. No framework or database imports: runs in tests too.

/** Says student view is on, for which class and period. Readable by the page (it holds nothing secret). */
export const VIEW_COOKIE = "stemwise-student-view";
/** Where the Test student's sign-in is kept: the cookies' name, in place of Supabase's own. */
export const TEST_AUTH_COOKIE = "stemwise-test-student-auth";
/** Test accounts' addresses. ".invalid" can never receive email. */
const TEST_EMAIL = /@test-student\.invalid$/i;
/** Asks the database to include the teacher's Test students, who are otherwise left out of everything a teacher reads. */
export const SHOW_TEST_STUDENT = { "x-show-test-student": "1" };
/** Tells the browser's other tabs that student view started, moved or ended. */
export const VIEW_CHANNEL = "stemwise-student-view";

export type StudentView = {
  courseId: string;
  periodId: string;
  /** The class's open periods, for Switch period. */
  periods: { id: string; label: string }[];
  /** The teacher page it was opened from: where Leave goes. */
  back: string;
};

type Cookie = { name: string; value: string };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const isTestEmail = (email: string) => TEST_EMAIL.test(email.trim());

/** A page of this site, or "/" for anything else (never another site). */
export function safePath(path: unknown): string {
  return typeof path === "string" && /^\/(?![/\\])[^\\\s]*$/.test(path) && path.length <= 600 ? path : "/";
}

export function writeView(view: StudentView): string {
  return JSON.stringify({ c: view.courseId, p: view.periodId, l: view.periods.map((x) => [x.id, x.label.slice(0, 40)]), b: safePath(view.back) });
}

/** The cookie's value, checked; null if it isn't one. */
export function readView(value: string | undefined | null): StudentView | null {
  if (!value) return null;
  for (const text of [value, tryDecode(value)]) {
    try {
      const v = JSON.parse(text ?? "") as { c?: unknown; p?: unknown; l?: unknown; b?: unknown };
      if (typeof v.c !== "string" || !UUID.test(v.c) || typeof v.p !== "string" || !UUID.test(v.p) || !Array.isArray(v.l)) return null;
      const periods = v.l.flatMap((x) => (Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string" ? [{ id: x[0], label: x[1] }] : []));
      return { courseId: v.c, periodId: v.p, periods, back: safePath(v.b) };
    } catch {
      // Try it decoded.
    }
  }
  return null;
}

function tryDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

const isTestAuth = (name: string) => name === TEST_AUTH_COOKIE || name.startsWith(`${TEST_AUTH_COOKIE}.`);
export const testAuthCookies = (all: Cookie[]) => all.filter((c) => isTestAuth(c.name)).map((c) => c.name);

/** Student view, when it's on: the cookie that says so and a Test student's sign-in are both there. */
export function viewFrom(all: Cookie[]): StudentView | null {
  const view = readView(all.find((c) => c.name === VIEW_COOKIE)?.value);
  return view && testAuthCookies(all).length > 0 ? view : null;
}

/** Supabase's cookie settings for whoever this browser is now: undefined is the person's own sign-in. */
export const authCookieFor = (all: Cookie[]) => (viewFrom(all) ? { name: TEST_AUTH_COOKIE } : undefined);

/**
 * Whose sign-in this browser has right now, read from its cookies: another tab
 * can change it while a page stays open. Null when there's none, or it can't be
 * read. Only for the browser's own upkeep: it isn't checked, so it proves nothing.
 */
export function signedInAs(all: Cookie[]): string | null {
  const mine = viewFrom(all) ? isTestAuth : (name: string) => /^sb-.+-auth-token(\.\d+)?$/.test(name);
  const part = (name: string) => Number(/\.(\d+)$/.exec(name)?.[1] ?? 0);
  const text = all
    .filter((c) => mine(c.name))
    .sort((a, b) => part(a.name) - part(b.name))
    .map((c) => c.value)
    .join("");
  const plain = (value: string) => atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  try {
    const session = JSON.parse(text.startsWith("base64-") ? plain(text.slice(7)) : (tryDecode(text) ?? "")) as { access_token: string };
    const { sub } = JSON.parse(plain(session.access_token.split(".")[1])) as { sub?: unknown };
    return typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}

/** document.cookie as name and value pairs. */
export const parseCookies = (text: string): Cookie[] =>
  text.split("; ").flatMap((pair) => {
    const at = pair.indexOf("=");
    return at > 0 ? [{ name: pair.slice(0, at), value: pair.slice(at + 1) }] : [];
  });

export const periodName = (view: StudentView) => view.periods.find((p) => p.id === view.periodId)?.label ?? "this period";

/** What the teacher was looking at, so student view opens the matching page. */
export type ViewTarget = {
  courseId: string;
  periodId: string | null;
  page: "class" | "work" | "grades" | "syllabus" | "practice" | "tests" | "labs" | "videos" | "hand-ins" | "resources";
  itemId: string | null;
};
const ITEM_PAGES = ["practice", "tests", "labs", "videos", "hand-ins", "resources"] as const;

/** From a teacher page's address; null outside a class. */
export function viewTarget(pathname: string, search: string): ViewTarget | null {
  const [, root, courseId, page, itemId, sub, subId] = pathname.split("/");
  if (root !== "classes" || !courseId || !UUID.test(courseId)) return null;
  const query = new URLSearchParams(search).get("period");
  const inPath = sub === "periods" && subId && UUID.test(subId) ? subId : null;
  const periodId = inPath ?? (query && UUID.test(query) ? query : null);
  const item = ITEM_PAGES.find((x) => x === page);
  if (item && itemId && UUID.test(itemId)) return { courseId, periodId, page: item, itemId };
  if (page === "units") return { courseId, periodId, page: "work", itemId: null };
  if (page === "grades" || page === "syllabus") return { courseId, periodId, page, itemId: null };
  return { courseId, periodId, page: "class", itemId: null };
}

/** After Switch period: the same page if it's the class's or Home; an item belongs to one period, so its class instead. */
export function pathAfterSwitch(pathname: string, courseId: string): string {
  return pathname === "/" || pathname === `/classes/${courseId}` || pathname.startsWith(`/classes/${courseId}/`) ? pathname : `/classes/${courseId}`;
}

export type TestStudentWork = { assessments: number; labs: number; practice_answers: number; videos: number; hand_ins: number };

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "This removes 2 assessments, 1 lab and 14 practice answers, with their scores." */
export function resetSentence(work: TestStudentWork | null): string {
  if (!work) return "It hasn't done anything here yet.";
  const parts = [
    work.assessments > 0 && count(work.assessments, "assessment"),
    work.labs > 0 && count(work.labs, "lab"),
    work.videos > 0 && count(work.videos, "video"),
    work.hand_ins > 0 && count(work.hand_ins, "hand-in"),
    work.practice_answers > 0 && count(work.practice_answers, "practice answer"),
  ].filter((x): x is string => Boolean(x));
  if (parts.length === 0) return "It hasn't done any work here yet. Extensions and extra attempts you gave it are cleared too.";
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `This removes ${list}, with ${work.assessments + work.labs + work.videos + work.hand_ins + work.practice_answers === 1 ? "its score" : "their scores"}.`;
}
