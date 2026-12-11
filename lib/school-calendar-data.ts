import { io } from "next/cache";
import { getLab } from "@/lib/labs/registry";
import { schoolYearOf, type DayTypeInfo } from "@/lib/school-calendar";
import { createClient } from "@/lib/supabase/server";

// Reads for the School calendar page and Needs attention (docs/due-days-design.md
// §3). RLS keeps every table to the signed-in teacher's own calendars. Call
// after requireTeacher(), inside <Suspense>.

export type SchoolCalendar = {
  id: string;
  schoolYear: string;
  source: "google" | "manual";
  googleCalendarId: string | null;
  timeZone: string;
  firstDay: string | null;
  lastDay: string | null;
  extraDayTitles: string[];
  ignoredEvents: { title: string; days: number }[];
  syncedAt: string | null;
  syncError: string | null;
  syncFailedSince: string | null;
};

export type DayType = DayTypeInfo & {
  color: string | null;
  inUse: boolean;
  /** Dates this kind of day is used on (hand marks included). */
  days: number;
};

export type SchoolPeriod = { id: string; name: string; position: number };

/** One date: the day type it resolves to (a hand mark wins), what the calendar said, and any mark. */
export type SchoolDay = {
  dayTypeId: string | null;
  calendarTypeId: string | null;
  eventTitle: string | null;
  otherTitles: string[];
  marked: boolean;
};

export type LinkablePeriod = { id: string; className: string; section: string | null; schoolPeriodId: string | null };

export type CalendarMove = {
  kind: "practice" | "lab" | "quiz" | "test";
  itemId: string;
  title: string;
  period: string | null;
  oldOpensAt: string | null;
  oldDueAt: string | null;
  newOpensAt: string | null;
  newDueAt: string | null;
  state: "move" | "earlier" | "past" | "started" | "graded_earlier" | "no_meeting";
  dayTitle: string | null;
  provisional: boolean;
  timeLimitMinutes: number | null;
};

export type SchoolCalendarPage = {
  schoolYear: string;
  calendar: SchoolCalendar | null;
  /** An earlier year's calendar exists ("Copy last year's times"). */
  canCopyLastYear: boolean;
  dayTypes: DayType[];
  schoolPeriods: SchoolPeriod[];
  days: Record<string, SchoolDay>;
  periods: LinkablePeriod[];
  moves: CalendarMove[];
  pendingSince: string | null;
};

const hhmm = (t: string) => t.slice(0, 5);

export async function getSchoolCalendarPage(teacherId: string, year?: string): Promise<SchoolCalendarPage> {
  await io();
  const supabase = await createClient();
  const schoolYear = year && /^\d{4}-\d{2}$/.test(year) ? year : schoolYearOf(new Date());
  const [cals, classes] = await Promise.all([
    supabase.from("school_calendars").select("*").eq("teacher_id", teacherId),
    supabase
      .from("classes")
      .select("id, section, course_id, school_period_id")
      .eq("teacher_id", teacherId)
      .eq("school_year", schoolYear)
      .is("archived_at", null),
  ]);
  if (cals.error || classes.error) throw new Error("Could not load your school calendar.");
  const row = (cals.data ?? []).find((c) => c.school_year === schoolYear);
  const canCopyLastYear = (cals.data ?? []).some((c) => (c.school_year as string) < schoolYear);
  const courseIds = [...new Set((classes.data ?? []).map((c) => c.course_id as string))];
  const courses = courseIds.length
    ? await supabase.from("courses").select("id, name").in("id", courseIds)
    : { data: [], error: null };
  if (courses.error) throw new Error("Could not load your school calendar.");
  const courseName = new Map((courses.data ?? []).map((c) => [c.id as string, c.name as string]));
  const periods: LinkablePeriod[] = (classes.data ?? [])
    .map((c) => ({
      id: c.id as string,
      className: courseName.get(c.course_id as string) ?? "Class",
      section: (c.section as string | null) ?? null,
      schoolPeriodId: (c.school_period_id as string | null) ?? null,
    }))
    .sort((a, b) => a.className.localeCompare(b.className) || (a.section ?? "").localeCompare(b.section ?? "", undefined, { numeric: true }));

  const empty = { schoolYear, calendar: null, canCopyLastYear, dayTypes: [], schoolPeriods: [], days: {}, periods, moves: [], pendingSince: null };
  if (!row) return empty;

  const calendar: SchoolCalendar = {
    id: row.id,
    schoolYear,
    source: row.source,
    googleCalendarId: row.google_calendar_id,
    timeZone: row.time_zone,
    firstDay: row.first_day,
    lastDay: row.last_day,
    extraDayTitles: row.extra_day_titles ?? [],
    ignoredEvents: row.ignored_events ?? [],
    syncedAt: row.synced_at,
    syncError: row.sync_error,
    syncFailedSince: row.sync_failed_since,
  };
  const [types, sps, days, changes, moves] = await Promise.all([
    supabase
      .from("day_types")
      .select("id, title, parent_id, times_set_at, color, in_use, day_type_time_sets(weekdays, day_type_times(school_period_id, starts_at, ends_at))")
      .eq("school_calendar_id", row.id),
    supabase.from("school_periods").select("id, name, position").eq("school_calendar_id", row.id).order("position"),
    supabase.from("school_days").select("date, source, day_type_id, event_title, other_titles").eq("school_calendar_id", row.id).limit(5000),
    supabase.from("calendar_changes").select("detected_at").eq("school_calendar_id", row.id).eq("status", "pending").maybeSingle(),
    supabase.rpc("calendar_moves", { p_calendar_id: row.id }),
  ]);
  if (types.error || sps.error || days.error || changes.error || moves.error) throw new Error("Could not load your school calendar.");

  const byDate: Record<string, SchoolDay> = {};
  for (const d of days.data ?? []) {
    const entry = (byDate[d.date] ??= { dayTypeId: null, calendarTypeId: null, eventTitle: null, otherTitles: [], marked: false });
    if (d.source === "calendar") {
      entry.calendarTypeId = d.day_type_id;
      entry.eventTitle = d.event_title;
      entry.otherTitles = d.other_titles ?? [];
      if (!entry.marked) entry.dayTypeId = d.day_type_id;
    } else {
      entry.marked = true;
      entry.dayTypeId = d.day_type_id;
    }
  }
  const counts = new Map<string, number>();
  for (const d of Object.values(byDate)) if (d.dayTypeId) counts.set(d.dayTypeId, (counts.get(d.dayTypeId) ?? 0) + 1);

  const dayTypes: DayType[] = (types.data ?? [])
    .map((t) => ({
      id: t.id as string,
      title: t.title as string,
      parentId: (t.parent_id as string | null) ?? null,
      timesSet: t.times_set_at !== null,
      color: (t.color as string | null) ?? null,
      inUse: Boolean(t.in_use),
      days: counts.get(t.id as string) ?? 0,
      sets: ((t.day_type_time_sets ?? []) as { weekdays: number[]; day_type_times: { school_period_id: string; starts_at: string; ends_at: string }[] }[])
        .map((set) => ({
          weekdays: set.weekdays ?? [],
          times: (set.day_type_times ?? []).map((x) => ({ schoolPeriodId: x.school_period_id, startsAt: hhmm(x.starts_at), endsAt: hhmm(x.ends_at) })),
        }))
        .sort((a, b) => (a.weekdays[0] ?? 0) - (b.weekdays[0] ?? 0)),
    }))
    .sort((a, b) => b.days - a.days || a.title.localeCompare(b.title));

  return {
    schoolYear,
    calendar,
    canCopyLastYear,
    dayTypes,
    schoolPeriods: (sps.data ?? []) as SchoolPeriod[],
    days: byDate,
    periods,
    moves: ((moves.data ?? []) as Record<string, unknown>[]).map((m) => ({
      kind: m.kind as CalendarMove["kind"],
      itemId: m.item_id as string,
      title: m.kind === "lab" ? (getLab(m.title as string)?.name ?? "Lab") : (m.title as string),
      period: (m.period as string | null) ?? null,
      oldOpensAt: (m.old_opens_at as string | null) ?? null,
      oldDueAt: (m.old_due_at as string | null) ?? null,
      newOpensAt: (m.new_opens_at as string | null) ?? null,
      newDueAt: (m.new_due_at as string | null) ?? null,
      state: m.state as CalendarMove["state"],
      dayTitle: (m.day_title as string | null) ?? null,
      provisional: Boolean(m.provisional),
      timeLimitMinutes: (m.time_limit_minutes as number | null) ?? null,
    })),
    pendingSince: (changes.data?.detected_at as string | undefined) ?? null,
  };
}

export type CalendarAttention = {
  /** Due times a change would move (state move or earlier). */
  moves: number;
  pendingSince: string | null;
  /** Kinds of day in use without their own times. */
  newDayTypes: string[];
  /** Failing for 3 days or more (Q12): since when. */
  failingSince: string | null;
  /** Dates with two day events (Q11). */
  doubleDays: number;
};

/** Needs attention on Home: one line per thing the school calendar needs. Null when nothing. */
export async function getCalendarAttention(teacherId: string): Promise<CalendarAttention | null> {
  await io();
  const supabase = await createClient();
  const { data: cal, error } = await supabase
    .from("school_calendars")
    .select("id, sync_failed_since")
    .eq("teacher_id", teacherId)
    .eq("school_year", schoolYearOf(new Date()))
    .maybeSingle();
  if (error) throw new Error("Could not load your school calendar.");
  if (!cal) return null;
  const [types, doubles, moves, change] = await Promise.all([
    supabase.from("day_types").select("title").eq("school_calendar_id", cal.id).eq("in_use", true).is("times_set_at", null),
    supabase.from("school_days").select("date", { count: "exact", head: true }).eq("school_calendar_id", cal.id).eq("source", "calendar").neq("other_titles", "{}"),
    supabase.rpc("calendar_moves", { p_calendar_id: cal.id }),
    supabase.from("calendar_changes").select("detected_at").eq("school_calendar_id", cal.id).eq("status", "pending").maybeSingle(),
  ]);
  if (types.error || doubles.error || moves.error || change.error) throw new Error("Could not load your school calendar.");
  const failingSince =
    cal.sync_failed_since && Date.parse(cal.sync_failed_since) <= Date.now() - 3 * 86_400_000 ? (cal.sync_failed_since as string) : null;
  const n = ((moves.data ?? []) as { state: string }[]).filter((m) => m.state === "move" || m.state === "earlier").length;
  const result: CalendarAttention = {
    moves: n,
    pendingSince: (change.data?.detected_at as string | undefined) ?? null,
    newDayTypes: (types.data ?? []).map((t) => t.title as string).sort(),
    failingSince,
    doubleDays: doubles.count ?? 0,
  };
  return result.moves || result.newDayTypes.length || result.failingSince || result.doubleDays ? result : null;
}
