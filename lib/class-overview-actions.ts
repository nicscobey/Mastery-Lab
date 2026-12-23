"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import {
  CONTACT_NOTE_MAX,
  DATE_NOTE_MAX,
  DATE_TITLE_MAX,
  looksLikeEmail,
  OFFICE_HOURS_MAX,
  ROOM_MAX,
  type ContactFields,
  type DateFields,
} from "@/lib/class-overview";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD } from "@/lib/db-errors";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { isDate, meetingOn } from "@/lib/school-meetings";
import { createClient } from "@/lib/supabase/server";
import { cleanLinkUrl } from "@/lib/unit-links";

// The teacher's Overview tab (docs/class-overview-design.md): contact details,
// and dates added to a unit. Students can see both, so nothing saves until a
// button is pressed. Every write is an RPC that checks the class is theirs.

export type OverviewResult = { ok: true } | { error: string; field?: string };

const refresh = (courseId: string) => revalidatePath(`/classes/${courseId}`, "layout");
const strings = (...v: unknown[]) => v.every((x) => typeof x === "string");

export async function saveContact(courseId: string, f: ContactFields): Promise<OverviewResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !f || !strings(f.email, f.room, f.officeHours, f.bookingUrl, f.noteHtml) || typeof f.everywhere !== "boolean") return { error: RELOAD };
  const email = f.email.trim();
  if (email && !looksLikeEmail(email)) return { error: "That isn't an email address. Check it, or leave it empty to show none.", field: "email" };
  if (f.room.trim().length > ROOM_MAX) return { error: `Keep the room to ${ROOM_MAX} letters or fewer.`, field: "room" };
  if (f.officeHours.trim().length > OFFICE_HOURS_MAX) return { error: `Keep office hours to ${OFFICE_HOURS_MAX} letters or fewer.`, field: "officeHours" };
  let url: string | null = null;
  if (f.bookingUrl.trim()) {
    const link = cleanLinkUrl(f.bookingUrl);
    if ("error" in link) return { error: link.error, field: "bookingUrl" };
    url = link.url;
  }
  const note = sanitizeRich(f.noteHtml, "short");
  if (note.length > CONTACT_NOTE_MAX) return { error: "Make the note shorter. Longer writing fits in your syllabus.", field: "note" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_teacher_contact", {
    p_course_id: courseId,
    p_everywhere: f.everywhere,
    p_email: email,
    p_room: f.room,
    p_office_hours: f.officeHours,
    p_booking_url: url,
    // An editor left empty still holds an empty paragraph.
    p_note_html: richToPlain(note, "short").trim() ? note : "",
  });
  if (error) return { error: explain(error) };
  refresh(courseId);
  if (f.everywhere) revalidatePath("/classes", "layout");
  return { ok: true };
}

/** Adds a date to a unit (`dateId` null), or changes one. */
export async function saveCourseDate(courseId: string, unitId: string, dateId: string | null, f: DateFields): Promise<OverviewResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(unitId) || (dateId !== null && !isUuid(dateId)) || !f || !strings(f.title, f.note) || !Array.isArray(f.days)) return { error: RELOAD };
  const title = f.title.trim();
  if (!title) return { error: "Say what's happening.", field: "title" };
  if (title.length > DATE_TITLE_MAX) return { error: `Keep it to ${DATE_TITLE_MAX} letters or fewer.`, field: "title" };
  if (f.note.trim().length > DATE_NOTE_MAX) return { error: `Keep the note to ${DATE_NOTE_MAX} letters or fewer.`, field: "note" };
  if (f.days.length === 0) return { error: "Pick a date for at least one period.", field: "days" };
  if (!f.days.every((d) => d && isUuid(d.classId) && isDate(d.on))) return { error: "That date can't be read. Pick it again.", field: "days" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_date", {
    p_unit_id: unitId,
    p_date_id: dateId,
    p_title: title,
    p_note: f.note.trim(),
    p_days: f.days.map((d) => ({ class_id: d.classId, on: d.on })),
  });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return { ok: true };
}

export async function deleteCourseDate(courseId: string, dateId: string): Promise<OverviewResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(dateId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_course_date", { p_date_id: dateId });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return { ok: true };
}

/**
 * The day each of these periods meets on or next after `date`, from the
 * school calendar. A period that isn't linked to it, or doesn't meet again,
 * is left out; the page then uses the same day.
 */
export async function nextDays(classIds: string[], date: string): Promise<Record<string, string>> {
  await requireTeacher();
  if (!isDate(date) || !Array.isArray(classIds) || classIds.length > 30 || !classIds.every(isUuid)) return {};
  const supabase = await createClient();
  const found = await Promise.all(classIds.map((id) => meetingOn(supabase, id, date).catch(() => null)));
  return Object.fromEntries(classIds.flatMap((id, i) => (found[i] ? [[id, found[i].meetsOn]] : [])));
}
