import { cache } from "react";
import { io } from "next/cache";
import { getMyClassNews } from "@/lib/class-news-data";
import { reportedBy } from "@/lib/help";
import { getHelpWaiting, getMyHelp, getReportedQuestions } from "@/lib/help-data";
import type { Words } from "@/lib/home-items";
import { getLab, labPageHref } from "@/lib/labs/registry";
import { NEWS_DAYS, dayIn, handedInText, helpNews, helpWaitingNews, newSince, newsList, workNews, type NewsDraft, type NewsItem, type NewsKind, type NewsState, type NewsWork } from "@/lib/news";
import { termName, type Term } from "@/lib/semesters";
import { PROBLEMS_AND_IDEAS, classGradesPath, classNewsPath, classPath, classSettingsPath, classUnitsPath, courseImportPath, gradeItemPath, needsAttentionPath, studentHandInPath, studentTestPath, studentVideoPath, testLivePath } from "@/lib/paths";
import { CHOICE_NAMES, type ClassChoice } from "@/lib/schools";
import { getCalendarAttention } from "@/lib/school-calendar-data";
import { getMyScores } from "@/lib/student-home-data";
import { hasFullCredit } from "@/lib/student-pages";
import { atMost } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { getHomeGrading, getNeedsAttention } from "@/lib/teacher-home-data";

// Reads for the News list (docs/home-news-design.md §6), on top of what Home
// reads. RLS and the RPCs' own checks keep each to the signed-in person.

type Row = Record<string, unknown>;

export const getNewsState = cache(async (): Promise<NewsState> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.from("news_state").select("read_to, opened, off_kinds").maybeSingle();
  if (error) throw new Error("Could not load your news.");
  return { readTo: (data?.read_to as string | null) ?? null, opened: (data?.opened as string[]) ?? [], off: (data?.off_kinds as NewsKind[]) ?? [] };
});

/** `partial`: something couldn't be read just now, so a line may be missing. */
export type News = { items: NewsItem[]; partial: boolean };

export async function getNews(user: { id: string; isTeacher: boolean; isAdmin: boolean }, tz: string): Promise<News> {
  const state = await getNewsState();
  const now = Date.now();
  const off = new Set(state.off);
  // Nobody waits for this list, and it looks at every class's work: two reads at a time, so it doesn't crowd out the pages.
  const gently = atMost(2);
  const parts = await Promise.allSettled(
    [
      ...(user.isTeacher ? teacherNews(user.id, state, off, tz) : studentNews(user.id, off, now, tz)),
      () => getMyHelp().then(helpNews),
      ...(user.isAdmin ? [() => getHelpWaiting().then((w) => helpWaitingNews(w, PROBLEMS_AND_IDEAS))] : []),
    ].map((part) => gently(part)),
  );
  for (const p of parts) if (p.status === "rejected") console.error("News:", p.reason);
  return {
    items: newsList(parts.flatMap((p) => (p.status === "fulfilled" ? p.value : [])), state, now),
    partial: parts.some((p) => p.status === "rejected"),
  };
}

type Part = () => Promise<NewsDraft[]>;

const said = (why: Words[], tz: string) => why.map((w) => w.map((p) => (typeof p === "string" ? p : dayIn(p.day, tz))).join("")).join(" · ");

function teacherNews(teacherId: string, state: NewsState, off: ReadonlySet<NewsKind>, tz: string): Part[] {
  return [
    () => events(off),
    ...(off.has("grading") ? [] : [() => grading(state)]),
    ...(off.has("attention") ? [] : [() => attention(tz), () => reported()]),
    ...(off.has("calendar") ? [] : [() => calendar(teacherId)]),
  ];
}

async function events(off: ReadonlySet<NewsKind>): Promise<NewsDraft[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("teacher_news_events");
  if (error) throw new Error(error.message);
  const { left, imports, moves, reminders, choices } = data as { left: Row[]; imports: Row[]; moves: Row[]; reminders: Row[]; choices?: Row[] };
  return [
    ...moves.map((m): NewsDraft => ({
      key: `move:${m.id}`,
      icon: "class",
      title: m.got ? `${m.course} is now yours` : `${m.course} is now ${m.other ? `${m.other}’s` : "another teacher’s"}`,
      detail: m.got && m.other ? `The school office moved it from ${m.other}` : "Moved by the school office",
      at: m.at as string,
      href: m.course_id ? classPath(m.course_id as string) : "/classes",
    })),
    ...(off.has("left") ? [] : left).map((l): NewsDraft => ({
      key: `left:${l.attempt_id}:${l.times}`,
      icon: "left",
      title: `${l.student} left ${l.title}${Number(l.times) > 1 ? ` ${l.times} times` : ""}`,
      detail: `${l.course}, ${l.period}`,
      at: l.at as string,
      href: testLivePath(l.course_id as string, l.test_id as string, l.class_id as string),
    })),
    ...(off.has("import") ? [] : imports).map((i): NewsDraft => ({
      key: `import:${i.id}`,
      icon: "file",
      title: i.status === "done" ? "Your Canvas course finished importing" : "Your Canvas course couldn’t be imported",
      detail: i.course as string,
      at: i.at as string,
      href: i.status === "done" ? classUnitsPath(i.course_id as string) : courseImportPath(i.course_id as string, i.id as string),
    })),
    ...(choices ?? []).map((c): NewsDraft => {
      const courses = c.courses as { id: string; name: string }[];
      return {
        key: `choice:${c.id}:${c.choice}`,
        icon: "class",
        title: `Your school made “${CHOICE_NAMES[c.choice as ClassChoice]}” the same for every class`,
        detail: `It changed in ${courses.map((x) => x.name).join(", ")}`,
        at: c.at as string,
        href: courses.length === 1 ? classSettingsPath(courses[0].id) : "/classes",
      };
    }),
    // An admin asked. It can't be turned off: the school is waiting for it.
    ...reminders.map((r): NewsDraft => ({
      key: `ready:${r.course_id}:${r.term}:${r.at}`,
      icon: "score",
      title: `Your ${termName(Number(r.term) as Term)} grades aren’t marked ready yet`,
      detail: `${r.course}. Your admin is waiting to close the semester.`,
      at: r.at as string,
      href: classGradesPath(r.course_id as string, { unit: "all", semester: Number(r.term) as Term }),
    })),
  ];
}

async function grading(state: NewsState): Promise<NewsDraft[]> {
  const items = await getHomeGrading();
  if (!items) throw new Error("Could not load the work to grade.");
  return items.flatMap((i) =>
    i.handedInAt[0]
      ? [
          {
            key: `grading:${i.key}:${i.handedInAt[0]}`,
            icon: "handin" as const,
            title: handedInText(i.title, i.waiting, newSince(i.handedInAt, state.readTo)),
            detail: i.courseName,
            at: i.handedInAt[0],
            href: gradeItemPath(i),
            read: i.dismissedId !== null,
          },
        ]
      : [],
  );
}

async function attention(tz: string): Promise<NewsDraft[]> {
  const { rows } = await getNeedsAttention();
  return rows.flatMap((r) =>
    r.at
      ? [{ key: `${r.key}:${r.at}`, icon: "person" as const, title: `${r.name}: ${said(r.why.slice(0, 1), tz)}${r.why.length > 1 ? `, and ${r.why.length - 1} more` : ""}`, detail: r.where, at: r.at, href: r.href }]
      : [],
  );
}

/** Questions students reported: one line for each. */
async function reported(): Promise<NewsDraft[]> {
  const list = await getReportedQuestions();
  if (!list) throw new Error("Could not load the reported questions.");
  return list.flatMap((q) =>
    q.dismissed
      ? []
      : [{ key: `reported:${q.key}:${q.latest}`, icon: "person" as const, title: `Reported by students: ${q.title}`, detail: `${reportedBy(q)}, ${q.course}`, at: q.latest, href: needsAttentionPath() }],
  );
}

async function calendar(teacherId: string): Promise<NewsDraft[]> {
  const c = await getCalendarAttention(teacherId);
  if (!c) return [];
  const base = { icon: "calendar" as const, detail: "School calendar", href: "/profile/school-calendar" };
  return [
    ...(c.moves > 0 && c.pendingSince
      ? [{ ...base, key: `calendar:${c.pendingSince}`, title: `The school calendar changed: ${c.moves} due ${c.moves === 1 ? "time" : "times"} would move`, at: c.pendingSince }]
      : []),
    ...(c.failingSince ? [{ ...base, key: `calendar:off:${c.failingSince}`, title: "Your school calendar has stopped updating", at: new Date(Date.parse(c.failingSince) + 3 * 86_400_000).toISOString() }] : []),
  ];
}

function studentNews(studentId: string, off: ReadonlySet<NewsKind>, now: number, tz: string): Part[] {
  const noWork = off.has("work") && off.has("tomorrow") && off.has("pastdue");
  return [posts, scores, ...(noWork ? [] : [() => myWork(studentId, now).then((w) => workNews(w, off, now, tz))])];
}

async function posts(): Promise<NewsDraft[]> {
  return (await getMyClassNews()).map((p) => {
    const at = p.changedAt ?? p.appearsAt;
    return { key: `news:${p.id}:${at}`, icon: "news", title: `Class news: ${p.title}`, detail: p.course, at, href: `${classNewsPath()}#${p.id}`, read: p.seen };
  });
}

/** Says a score is ready, never what it is. */
async function scores(): Promise<NewsDraft[]> {
  return (await getMyScores()).map((s) => ({
    key: `score:${s.key}:${s.at}`,
    icon: s.hasNote || s.feedback ? "note" : "score",
    title: s.feedback ? `${s.teacher} gave you feedback on ${s.title}` : s.hasNote ? `${s.teacher} left a note on ${s.title}` : `Your score is ready: ${s.title}`,
    detail: s.courseName,
    at: s.at,
    href: s.href,
  }));
}

/** The work of the last days, with only what the list needs: this runs while they're on any page. */
async function myWork(studentId: string, now: number): Promise<NewsWork[]> {
  await io();
  const supabase = await createClient();
  const since = new Date(now - (NEWS_DAYS + 1) * 86_400_000).toISOString();
  // Given lately, or due lately.
  const recent = (due: string) => `opens_at.gt.${since},${due}.gt.${since}`;
  const [practice, labs, videos, handIns, tests, hidden, periods] = await Promise.all([
    supabase.from("my_assignments").select("assignment_id, review_title, opens_at, due_at, mode, current_pct, best_pct_before_due, effective_pct, finalized, excused, class_id").or(recent("due_at")),
    supabase.from("my_lab_assignments").select("lab_assignment_id, lab_id, course_id, opens_at, effective_due_at, status, excused").or(recent("effective_due_at")),
    supabase.from("my_video_assignments").select("video_assignment_id, course_id, title, opens_at, effective_due_at, status, questions_total, finished_at, excused").or(recent("effective_due_at")),
    supabase.from("my_hand_ins").select("hand_in_assignment_id, course_id, title, opens_at, effective_due_at, status, excused").or(recent("effective_due_at")),
    supabase.from("my_tests").select("assessment_assignment_id, course_id, title, opens_at, my_close_at, status, excused").or(`${recent("my_close_at")},my_close_at.is.null`),
    supabase.from("student_hidden_items").select("item_kind, item_id, hidden_at"),
    supabase.from("class_enrollments").select("class_id, classes(course_id, courses(name))").eq("student_id", studentId),
  ]);
  for (const r of [practice, labs, videos, handIns, tests, hidden, periods]) if (r.error) throw new Error(r.error.message);
  const classRows = (periods.data ?? []) as unknown as { class_id: string; classes: { course_id: string; courses: { name: string } | null } | null }[];
  const names = new Map(classRows.flatMap((p) => (p.classes?.courses ? [[p.classes.course_id, p.classes.courses.name] as const] : [])));
  const courseOf = new Map(classRows.map((p) => [p.class_id, p.classes?.course_id]));
  const hiddenAt = new Map((hidden.data ?? []).map((h) => [`${h.item_kind}:${h.item_id}`, h.hidden_at as string]));
  const row = (r: Row, kind: NewsWork["kind"], id: string, title: string, course: string, due: string | null, finished: boolean, href: string): NewsWork => {
    const gone = hiddenAt.get(`${kind}:${id}`);
    return { kind, id, title, courseName: course, opensAt: r.opens_at as string, dueAt: due, finished: finished || r.excused === true, hidden: gone !== undefined && (due === null || Date.parse(gone) >= Date.parse(due)), href };
  };
  const inClass = (r: Row) => names.get(r.course_id as string) ?? "";
  return [
    ...(practice.data ?? []).map((r) =>
      row(r, "practice", r.assignment_id, r.review_title, names.get(courseOf.get(r.class_id) ?? "") ?? "", r.due_at, Number(r.current_pct ?? 0) >= 100 || hasFullCredit(r.mode, r.best_pct_before_due) || (r.finalized && Number(r.effective_pct ?? 0) >= 100), `/assignments/${r.assignment_id}`),
    ),
    ...(labs.data ?? []).map((r) =>
      row(r, "lab", r.lab_assignment_id, getLab(r.lab_id)?.name ?? "Lab", inClass(r), r.effective_due_at, !["not_started", "in_progress", "missing"].includes(r.status), labPageHref(r.lab_id, r.lab_assignment_id)),
    ),
    ...(videos.data ?? []).map((r) =>
      row(r, "video", r.video_assignment_id, r.title, inClass(r), r.effective_due_at, Number(r.questions_total) > 0 ? r.finished_at !== null : r.status === "watched", studentVideoPath(r.video_assignment_id)),
    ),
    ...(handIns.data ?? []).map((r) => row(r, "handin", r.hand_in_assignment_id, r.title, inClass(r), r.effective_due_at, r.status === "handed_in", studentHandInPath(r.hand_in_assignment_id))),
    ...(tests.data ?? []).map((r) =>
      row(r, "test", r.assessment_assignment_id, r.title, inClass(r), r.my_close_at, r.status === "submitted" || r.status === "closed", studentTestPath(r.assessment_assignment_id)),
    ),
  ];
}
