"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { NOT_ALLOWED, RELOAD, explain } from "@/lib/db-errors";
import { calendarSourceFrom, type BellRow, type ParsedFeed } from "@/lib/school-calendar";
import { readSchoolCalendar } from "@/lib/school-calendar-feed";
import { createClient } from "@/lib/supabase/server";

// The School calendar page (docs/due-days-design.md §3). Every write is an
// RPC that checks the calendar is the teacher's; these only shape input and
// turn errors into plain words.

export type CalendarActionResult = { error?: string; ok?: boolean; message?: string };

const PAGE = "/profile/school-calendar";
const SCHOOL_PAGE = "/admin/school/calendar";
const YEAR = /^\d{4}-\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A teacher, for their own calendar, or an admin, for the school's (docs/many-schools-design.md). The database checks which. */
async function requireKeeper() {
  const user = await requireUser();
  if (!user.isTeacher && !user.isAdmin) redirect("/");
}

function refresh() {
  revalidatePath(PAGE);
  revalidatePath(SCHOOL_PAGE);
  revalidatePath("/admin/school");
  revalidatePath("/");
}

/** Store a feed that was read. */
async function storeFeed(calendarId: string, feed: ParsedFeed): Promise<CalendarActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sync_school_calendar", {
    p_calendar_id: calendarId,
    p_events: feed.events,
    p_time_zone: feed.timeZone,
  });
  if (error) return { error: explain(error) };
  const days = (data as { days: number }).days;
  return { ok: true, message: days === 1 ? "Synced: 1 school day." : `Synced: ${days} school days.` };
}

/** A calendar's kinds of day and the titles the teacher counts as one (timed events titled with one count). */
async function kindsOf(calendarId: string): Promise<string[]> {
  const supabase = await createClient();
  const [types, cal] = await Promise.all([
    supabase.from("day_types").select("title").eq("school_calendar_id", calendarId),
    supabase.from("school_calendars").select("extra_day_titles").eq("id", calendarId).maybeSingle(),
  ]);
  return [...(types.data ?? []).map((t) => t.title as string), ...((cal.data?.extra_day_titles as string[] | null) ?? [])];
}

/** Fetch the feed and store it; a failure is recorded and the last good days stay. */
async function syncCalendar(calendarId: string, googleId: string, schoolYear: string): Promise<CalendarActionResult> {
  const supabase = await createClient();
  const result = await readSchoolCalendar(googleId, schoolYear, await kindsOf(calendarId));
  if (!result.ok) {
    await supabase.rpc("record_school_calendar_sync_error", { p_calendar_id: calendarId, p_error: result.error });
    return { error: result.error };
  }
  return storeFeed(calendarId, result.feed);
}

/**
 * Setup step 1: paste the Calendar ID (or its iCal or embed link), or a
 * school website's calendar link (https:// or webcal://). The feed
 * is read first: a calendar that can't be read (not public, no answer) isn't
 * saved, so setup stays open with the error and "My school doesn't have one".
 */
export async function connectGoogleCalendar(_: CalendarActionResult, formData: FormData): Promise<CalendarActionResult> {
  await requireKeeper();
  const raw = String(formData.get("calendar") ?? "");
  const year = String(formData.get("year") ?? "");
  const zone = String(formData.get("timeZone") ?? "") || "America/Los_Angeles";
  const parsed = calendarSourceFrom(raw);
  if ("error" in parsed) return { error: parsed.error };
  const id = parsed.source;
  if (!YEAR.test(year)) return { error: "Pick a school year." };
  const feed = await readSchoolCalendar(id, year);
  if (!feed.ok) return { error: feed.error };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_school_calendar", {
    p_school_year: year,
    p_source: "google",
    p_google_calendar_id: id,
    p_time_zone: zone,
    p_for_school: formData.get("forSchool") === "yes",
  });
  if (error) return { error: explain(error) };
  const r = await storeFeed(data as string, feed.feed);
  refresh();
  return r;
}

type CalendarRow = { teacher_id: string | null; school_year: string; source: string; time_zone: string; first_day: string | null; last_day: string | null };

async function readCalendar(calendarId: string): Promise<CalendarRow | null> {
  if (!isUuid(calendarId)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("school_calendars")
    .select("teacher_id, school_year, source, time_zone, first_day, last_day")
    .eq("id", calendarId)
    .maybeSingle();
  return (data as CalendarRow | null) ?? null;
}

/**
 * "Mark days by hand instead" (a Google calendar, often one that can't sync):
 * the kinds of day, bell times and linked periods stay; the days that came
 * from Google go, and the usual week fills the year. Needs the first and last
 * day of school if Google never gave them.
 */
export async function switchToManual(_: CalendarActionResult, formData: FormData): Promise<CalendarActionResult> {
  await requireKeeper();
  const cal = await readCalendar(String(formData.get("calendarId") ?? ""));
  if (!cal) return { error: NOT_ALLOWED };
  if (cal.source === "manual") return { ok: true, message: "This calendar is already marked by hand." };
  const first = String(formData.get("firstDay") ?? "") || cal.first_day || "";
  const last = String(formData.get("lastDay") ?? "") || cal.last_day || "";
  if (!DATE.test(first) || !DATE.test(last)) return { error: "Enter the first and last day of school." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_school_calendar", {
    p_school_year: cal.school_year,
    p_source: "manual",
    p_google_calendar_id: null,
    p_time_zone: cal.time_zone,
    p_first_day: first,
    p_last_day: last,
    p_for_school: cal.teacher_id === null,
  });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Now marked by hand. Fill the year from your usual week below." };
}

/**
 * "Use a Google Calendar instead" (a by-hand calendar): read the feed first,
 * and switch only if it works. Days marked by hand (the usual week included)
 * stay, and still win over the Google Calendar until the teacher clears them.
 */
export async function switchToGoogle(_: CalendarActionResult, formData: FormData): Promise<CalendarActionResult> {
  await requireKeeper();
  const calendarId = String(formData.get("calendarId") ?? "");
  const cal = await readCalendar(calendarId);
  if (!cal) return { error: NOT_ALLOWED };
  const parsed = calendarSourceFrom(String(formData.get("calendar") ?? ""));
  if ("error" in parsed) return { error: parsed.error };
  const id = parsed.source;
  const feed = await readSchoolCalendar(id, cal.school_year, await kindsOf(calendarId));
  if (!feed.ok) return { error: feed.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_school_calendar", {
    p_school_year: cal.school_year,
    p_source: "google",
    p_google_calendar_id: id,
    p_time_zone: cal.time_zone,
    p_for_school: cal.teacher_id === null,
  });
  if (error) return { error: explain(error) };
  const r = await storeFeed(calendarId, feed.feed);
  refresh();
  if (r.error) return r;
  const { count } = await supabase
    .from("school_days")
    .select("date", { count: "exact", head: true })
    .eq("school_calendar_id", calendarId)
    .eq("source", "teacher");
  const marks = count ?? 0;
  return {
    ok: true,
    message:
      marks === 0
        ? `Connected. ${r.message}`
        : `Connected. ${r.message} The ${marks} ${marks === 1 ? "day" : "days"} you marked by hand still ${marks === 1 ? "wins" : "win"} over the school calendar; clear them in School year settings to use the calendar's days.`,
  };
}

/** "My school doesn't have one": mark days by hand. */
export async function startManualCalendar(_: CalendarActionResult, formData: FormData): Promise<CalendarActionResult> {
  await requireKeeper();
  const year = String(formData.get("year") ?? "");
  const zone = String(formData.get("timeZone") ?? "") || "America/Los_Angeles";
  const first = String(formData.get("firstDay") ?? "");
  const last = String(formData.get("lastDay") ?? "");
  if (!YEAR.test(year)) return { error: "Pick a school year." };
  if (!DATE.test(first) || !DATE.test(last)) return { error: "Enter the first and last day of school." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_school_calendar", {
    p_school_year: year,
    p_source: "manual",
    p_google_calendar_id: null,
    p_time_zone: zone,
    p_first_day: first,
    p_last_day: last,
    p_for_school: formData.get("forSchool") === "yes",
  });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Saved. Now add your kinds of day." };
}

/** Time zone and first/last day of school (step 2, editable later). */
export async function saveCalendarSettings(_: CalendarActionResult, formData: FormData): Promise<CalendarActionResult> {
  await requireKeeper();
  const calendarId = String(formData.get("calendarId") ?? "");
  if (!isUuid(calendarId)) return { error: RELOAD };
  const supabase = await createClient();
  const { data: cal, error: readError } = await supabase
    .from("school_calendars")
    .select("teacher_id, school_year, source, google_calendar_id")
    .eq("id", calendarId)
    .maybeSingle();
  if (readError || !cal) return { error: NOT_ALLOWED };
  const first = String(formData.get("firstDay") ?? "");
  const last = String(formData.get("lastDay") ?? "");
  const { error } = await supabase.rpc("save_school_calendar", {
    p_school_year: cal.school_year,
    p_source: cal.source,
    p_google_calendar_id: cal.google_calendar_id,
    p_time_zone: String(formData.get("timeZone") ?? ""),
    p_first_day: DATE.test(first) ? first : null,
    p_last_day: DATE.test(last) ? last : null,
    p_for_school: cal.teacher_id === null,
  });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Saved." };
}

/** "Sync now". */
export async function syncNow(calendarId: string): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId)) return { error: RELOAD };
  const supabase = await createClient();
  const { data: cal } = await supabase.from("school_calendars").select("google_calendar_id, school_year, source").eq("id", calendarId).maybeSingle();
  if (!cal || cal.source !== "google" || !cal.google_calendar_id) return { error: "This school calendar is marked by hand." };
  const r = await syncCalendar(calendarId, cal.google_calendar_id, cal.school_year);
  refresh();
  return r;
}

/** "Copy last year's times" into this school year. */
export async function copyLastYear(year: string, forSchool = false): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!YEAR.test(year)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_last_year_calendar", { p_school_year: year, p_for_school: forSchool });
  if (error) return { error: explain(error) };
  const { data: cal } = await supabase.from("school_calendars").select("google_calendar_id, source").eq("id", data as string).maybeSingle();
  const r = cal?.source === "google" && cal.google_calendar_id ? await syncCalendar(data as string, cal.google_calendar_id, year) : { ok: true };
  refresh();
  return r.error ? r : { ok: true, message: "Copied last year's times." };
}

/** A kind of day's bell times ("Edit times", paste, copy from another). */
const weekdaysOk = (w: unknown): w is number[] => Array.isArray(w) && w.length <= 7 && w.every((d) => Number.isInteger(d) && d >= 1 && d <= 7);

/**
 * Save one set of a kind of day's bell times: `weekdays` [] is "Every
 * weekday", [1, 5] is Mon & Fri. `replaces`: the weekdays the set had before,
 * when the teacher changed them.
 */
export async function saveDayTypeTimes(
  dayTypeId: string,
  rows: BellRow[],
  copiedFromId: string | null,
  weekdays: number[] = [],
  replaces: number[] | null = null,
): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(dayTypeId) || (copiedFromId !== null && !isUuid(copiedFromId))) return { error: RELOAD };
  if (!weekdaysOk(weekdays) || (replaces !== null && !weekdaysOk(replaces))) return { error: RELOAD };
  if (!Array.isArray(rows) || rows.length > 30) return { error: "At most 30 periods." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_day_type_times", {
    p_day_type_id: dayTypeId,
    p_times: rows.map((r) => ({ period: String(r.period ?? ""), starts_at: String(r.startsAt ?? ""), ends_at: String(r.endsAt ?? "") })),
    p_copied_from_id: copiedFromId,
    p_weekdays: weekdays,
    p_replaces: replaces,
  });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Times saved." };
}

/** Remove one set of a kind of day's times ("Every weekday" too). */
export async function deleteTimeSet(dayTypeId: string, weekdays: number[]): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(dayTypeId) || !weekdaysOk(weekdays)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_day_type_time_set", { p_day_type_id: dayTypeId, p_weekdays: weekdays });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Times removed." };
}

/** "Add a kind of day" (by hand), or "Use as a kind of day" for one of the other events. */
export async function addDayType(calendarId: string, title: string): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId) || typeof title !== "string" || !title.trim()) return { error: "Name the kind of day." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_day_type", { p_calendar_id: calendarId, p_title: title.slice(0, 200) });
  if (error) return { error: explain(error) };
  const { data: cal } = await supabase.from("school_calendars").select("google_calendar_id, school_year, source").eq("id", calendarId).maybeSingle();
  if (cal?.source === "google" && cal.google_calendar_id) await syncCalendar(calendarId, cal.google_calendar_id, cal.school_year);
  refresh();
  return { ok: true, message: `Added “${title.trim()}”.` };
}

export async function deleteDayType(dayTypeId: string): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(dayTypeId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_day_type", { p_day_type_id: dayTypeId });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Deleted." };
}

/** Setup step 5: a STEMwise period's school period (null: not linked). */
export async function linkSchoolPeriod(periodId: string, schoolPeriodId: string | null): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(periodId) || (schoolPeriodId !== null && !isUuid(schoolPeriodId))) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("link_school_period", { p_class_id: periodId, p_school_period_id: schoolPeriodId });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Saved." };
}

/** "Link all N as guessed": several links, then one refresh. */
export async function linkSchoolPeriods(links: { periodId: string; schoolPeriodId: string }[]): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!Array.isArray(links) || links.length > 50 || links.some((l) => !isUuid(l.periodId) || !isUuid(l.schoolPeriodId))) {
    return { error: RELOAD };
  }
  const supabase = await createClient();
  for (const l of links) {
    const { error } = await supabase.rpc("link_school_period", { p_class_id: l.periodId, p_school_period_id: l.schoolPeriodId });
    if (error) {
      refresh();
      return { error: explain(error) };
    }
  }
  refresh();
  return { ok: true, message: `Linked ${links.length} ${links.length === 1 ? "period" : "periods"}.` };
}

/** "Mark this day…" for a date or a range: a kind of day, or "none" for no school. */
export async function markDays(calendarId: string, from: string, to: string, dayTypeId: string | "none"): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId) || !DATE.test(from) || !DATE.test(to) || (dayTypeId !== "none" && !isUuid(dayTypeId))) {
    return { error: RELOAD };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_school_days", {
    p_calendar_id: calendarId,
    p_from: from,
    p_to: to,
    p_day_type_id: dayTypeId === "none" ? null : dayTypeId,
  });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: from === to ? "Day marked." : "Days marked." };
}

/** "Go back to the school calendar" for a date or range; both null clears every mark. */
export async function clearMarks(calendarId: string, from: string | null, to: string | null): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId) || (from !== null && !DATE.test(from)) || (to !== null && !DATE.test(to))) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clear_school_day_marks", { p_calendar_id: calendarId, p_from: from, p_to: to });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: from ? "Back to the school calendar." : `Cleared ${data as number} marks.` };
}

/** "The usual week" (5 choices, Monday to Friday) and "Alternate A and B". */
export async function fillYear(calendarId: string, weekdays: (string | null)[], alternate: [string, string] | null): Promise<CalendarActionResult> {
  await requireKeeper();
  const ok = (v: string | null) => v === null || isUuid(v);
  if (!isUuid(calendarId) || !Array.isArray(weekdays) || weekdays.length !== 5 || !weekdays.every(ok)) return { error: RELOAD };
  if (alternate && !(alternate.length === 2 && alternate.every((v) => isUuid(v)))) return { error: "Pick two kinds of day to alternate." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fill_school_year", { p_calendar_id: calendarId, p_weekdays: weekdays, p_alternate: alternate });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: `Filled ${data as number} days.` };
}

/** "Move N": the ticked rows move; the others keep their times for good. */
export async function applyMoves(calendarId: string, items: { kind: string; id: string }[]): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId) || !Array.isArray(items) || items.length > 500) return { error: RELOAD };
  if (!items.every((i) => ["practice", "lab", "quiz", "test"].includes(i?.kind) && isUuid(i?.id))) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_calendar_moves", { p_calendar_id: calendarId, p_items: items });
  if (error) return { error: explain(error) };
  refresh();
  const n = data as number;
  return { ok: true, message: n === 1 ? "Moved 1 due time." : `Moved ${n} due times.` };
}

/** "Keep the old times". */
export async function keepTimes(calendarId: string): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("keep_calendar_times", { p_calendar_id: calendarId });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true, message: "Kept the old times." };
}


// One calendar for the whole school (docs/many-schools-design.md) ----------------------

/** "Use Ms. Rivera's for the school": a copy the admins keep, and every teacher's follows it. */
export async function takeForSchool(calendarId: string): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("use_calendar_for_school", { p_calendar_id: calendarId });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true };
}

/** Every teacher keeps their copy, and can change it again. */
export async function stopSchoolCalendar(calendarId: string): Promise<CalendarActionResult> {
  await requireKeeper();
  if (!isUuid(calendarId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stop_school_calendar", { p_calendar_id: calendarId });
  if (error) return { error: explain(error) };
  refresh();
  return { ok: true };
}
