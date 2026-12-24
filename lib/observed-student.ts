import { cookies } from "next/headers";
import { getLinkedStudents, type LinkedStudent } from "@/lib/family";
import { LAST_STUDENT } from "@/lib/observers";

/** The student an observer looked at last (on this device), else their first; null when they follow nobody. */
export async function lastStudent(): Promise<LinkedStudent | null> {
  const [students, jar] = await Promise.all([getLinkedStudents(), cookies()]);
  const id = jar.get(LAST_STUDENT)?.value;
  return students.find((s) => s.id === id) ?? students[0] ?? null;
}
