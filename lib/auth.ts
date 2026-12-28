import { cache } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { getMySchools } from "@/lib/schools-data";
import type { MySchool, SchoolLook } from "@/lib/schools";
import { createClient } from "@/lib/supabase/server";
import { endedByAdmin } from "@/lib/supabase/signed-out";

export type AppRole = "student" | "teacher" | "admin" | "parent";

export type CurrentUser = {
  id: string;
  email: string | null;
  displayName: string;
  /** Still the name sign-up derived from the email address. */
  hasDefaultName: boolean;
  roles: AppRole[];
  /** The school being used (docs/many-schools-design.md). Null for someone at none, such as an observer. */
  school: SchoolLook | null;
  /** Every school they work at. */
  schools: MySchool[];
  /** A teacher, and at the school being used. */
  isTeacher: boolean;
  /** An admin of the school being used. */
  isAdmin: boolean;
  /** Works for STEMwise: looks after the schools, never sees students. */
  isStaff: boolean;
  /** Their school lets teachers make classes too. */
  teachersMakeClasses: boolean;
  /** An observer: joined with the school office's invitation (docs/observers-design.md). */
  isParent: boolean;
  /** The school office: may invite observers and see who follows whom (admins may too). */
  isOffice: boolean;
  /** A period's Test student: the teacher, in student view. */
  isTestStudent: boolean;
};

/**
 * The signed-in user, or null. Reads the session cookie, so call it only
 * inside a <Suspense> boundary (Cache Components) or in a Server Action /
 * Route Handler. Deduplicated per request with React's cache().
 *
 * getClaims() verifies the JWT; never trust getSession() on the server.
 * Roles come from public.user_roles through RLS (a user can read their own
 * rows), so they reflect the database, not anything the client sent.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // The Supabase client reads the clock (Date.now()) when it loads and checks
  // the session. With Cache Components, io() marks that as request-time work
  // so it isn't evaluated while prerendering. It resolves immediately during
  // requests, Server Actions and Route Handlers.
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) {
    return null;
  }

  const [profile, office, mine] = await Promise.all([
    supabase.from("profiles").select("display_name, user_roles!user_roles_user_id_fkey(role)").eq("id", claims.sub).maybeSingle(),
    supabase.rpc("am_i_office"),
    getMySchools(),
  ]);
  // An admin ended this sign-in: forget it, then to Sign in.
  if (endedByAdmin(profile.error)) redirect("/auth/signed-out");
  // The database is busy or can't be reached. Without their roles a teacher would be shown a student's pages.
  if (profile.error || !mine) throw new Error("Could not load your account.");

  const email = typeof claims.email === "string" ? claims.email : null;
  const roleList = ((profile.data?.user_roles ?? []) as { role: AppRole }[]).map((row) => row.role);

  const displayName = profile.data?.display_name ?? email ?? "Your account";
  return {
    id: claims.sub,
    email,
    displayName,
    // Mirrors private.handle_new_user: the part of the email before "@".
    hasDefaultName: email !== null && displayName === email.split("@")[0].trim().slice(0, 80),
    roles: roleList,
    school: mine.school,
    schools: mine.schools,
    isTeacher: roleList.includes("teacher") && (mine.teacher || mine.school === null),
    isAdmin: mine.admin,
    isStaff: mine.staff,
    teachersMakeClasses: mine.teachersMakeClasses,
    isParent: roleList.includes("parent"),
    isOffice: office.data === true,
    isTestStudent: claims.app_metadata?.test_student === true,
  };
});

/** The signed-in user; redirects to /login otherwise. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

/** A signed-in teacher; others are sent to the dashboard. */
export async function requireTeacher(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isTeacher) {
    redirect("/");
  }
  return user;
}

/** Someone who works for STEMwise; others are sent Home. */
export async function requireStaff(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isStaff) redirect("/");
  return user;
}

/** The school office, or an admin; others are sent Home. */
export async function requireOffice(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isOffice) redirect("/");
  return user;
}
