import { cache } from "react";
import { io } from "next/cache";
import { getLab } from "@/lib/labs/registry";
import { toStudentRecord, type MissedDay, type RawStudentRecord, type StudentRecord } from "@/lib/student-record";
import { createClient } from "@/lib/supabase/server";

// Reads a student's attendance and conduct. The database decides who may see
// them, and what of them (docs/attendance-conduct-design.md).

/** Null when there are none, or they aren't this person's to see: then nothing about them shows. */
export const getStudentRecord = cache(async (studentId: string): Promise<StudentRecord | null> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_record", { p_student_id: studentId });
  if (error) throw new Error("Could not load the attendance.");
  return data ? toStudentRecord(data as RawStudentRecord) : null;
});

/** Whether this person has a page of every date about the student: conduct isn't there for a tutor. */
export async function hasRecordPage(studentId: string, page: "attendance" | "conduct"): Promise<boolean> {
  const record = await getStudentRecord(studentId);
  return record !== null && (page === "attendance" || record.conduct !== null);
}

type RawMissed = { on: string; class_id: string; week: string | null; dates: string[]; work: { kind: string; id: string; title: string | null; lab_id: string | null; due_at: string | null }[]; unit: string | null };

/** What each class did on the days this student was absent. */
export async function getMissedDays(studentId: string): Promise<MissedDay[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_missed_days", { p_student_id: studentId });
  if (error) throw new Error("Could not load what was missed.");
  return (data as RawMissed[]).map((d) => ({
    on: d.on,
    classId: d.class_id,
    week: d.week,
    dates: d.dates,
    work: d.work.map((w) => ({ id: w.id, title: w.kind === "lab" ? (getLab(w.lab_id ?? "")?.name ?? "Lab") : (w.title ?? ""), dueAt: w.due_at })),
    unit: d.unit,
  }));
}
