import { io } from "next/cache";
import type { AdminChange, PeopleCounts, Person, PersonKind, PersonRow } from "@/lib/admin-people";
import { createClient } from "@/lib/supabase/server";

// Admin › People: reading. The database checks the admin role on every call
// and never gives back work, scores or grades (migration 20270815120000).

type Row = {
  id: string; name: string; email: string | null; kind: PersonKind; admin: boolean; names: string[]; classes: number; students: number; last_here: string | null; off: boolean;
};

export async function getPeople(options: { search: string; kind: PersonKind | null; limit: number }): Promise<{ people: PersonRow[]; counts: PeopleCounts }> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_people", {
    p_search: options.search || null, p_kind: options.kind, p_limit: options.limit, p_offset: 0,
  });
  if (error) throw new Error(error.message);
  const { people, counts } = data as { people: Row[]; counts: PeopleCounts };
  return { counts, people: people.map(({ last_here, ...p }) => ({ ...p, lastHere: last_here })) };
}

type PersonJson = {
  id: string; name: string; email: string | null; confirmed: boolean; me: boolean; roles: string[] | null; elsewhere: boolean; last_here: string | null;
  off: { at: string; by: string | null } | null;
  in_classes: { course_id: string; class: string; period: string; teacher: string }[];
  teaches: { course_id: string; class: string; periods: string[]; students: number }[];
  observers: Person["observers"]; follows: Person["follows"]; changes: AdminChange[];
};

/** One person, or null when there's nobody with that id. */
export async function getPerson(id: string): Promise<Person | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_person", { p_person_id: id });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const p = data as PersonJson;
  const roles = p.roles ?? [];
  const isTeacher = roles.includes("teacher");
  const isAdmin = roles.includes("admin");
  return {
    id: p.id, name: p.name, email: p.email, confirmed: p.confirmed, me: p.me, elsewhere: p.elsewhere, isTeacher, isAdmin,
    kind: isTeacher ? "teacher" : roles.includes("parent") && p.in_classes.length === 0 ? "observer" : isAdmin ? "teacher" : "student",
    lastHere: p.last_here, off: p.off,
    inClasses: p.in_classes.map((c) => ({ courseId: c.course_id, name: c.class, period: c.period, teacher: c.teacher })),
    teaches: p.teaches.map((c) => ({ courseId: c.course_id, name: c.class, periods: c.periods, students: c.students })),
    observers: p.observers, follows: p.follows, changes: p.changes,
  };
}
