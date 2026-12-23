import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/app/ui/logo";
import { PhoneMenu } from "@/app/ui/phone-menu";
import { NavLinks, NavPlaceholder } from "@/app/ui/nav-link";
import { getCurrentUser } from "@/lib/auth";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { getClassChoices } from "@/lib/class-content";
import { getStudentCourses } from "@/lib/student-pages-data";
import { schoolYearFor } from "@/lib/school-year";
import { SignOutButton } from "@/app/ui/sign-out-button";

function roleLabel(user: { isAdmin: boolean; isTeacher: boolean; isParent: boolean }) {
  if (user.isTeacher) return "Teacher";
  if (user.isAdmin) return "Admin";
  if (user.isParent) return "Parent";
  return "Student";
}

// Reads the session, so it always renders inside <Suspense>.
async function UserCard() {
  const user = await getCurrentUser();
  if (!user) return null;
  const words = user.displayName.trim().split(/\s+/);
  const initials = (
    words.length > 1 ? `${words[0][0]}${words[words.length - 1][0]}` : user.displayName.slice(0, 2)
  ).toUpperCase();

  return (
    <div className="border-t border-white/30 px-3 py-3">
      <Link
        href="/profile"
        title="Your profile"
        data-tour="nav-profile"
        className="flex items-center gap-3 min-h-11 rounded-lg px-3 py-1 hover:bg-white/14"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-white text-sm font-semibold text-white">
          {initials}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">
            {user.displayName}
          </p>
          <p className="truncate text-xs text-onnavy">{roleLabel(user)}</p>
        </div>
      </Link>
      <SignOutButton className="mt-1 min-h-11 w-full px-3 text-left" />
    </div>
  );
}

// The role comes from the session, so the role-specific links stream in; the
// shell shows only Home and grey bars (NavPlaceholder), never a role's links. Teachers also get this school year's
// open classes under My Classes, students their current classes under Classes.
async function RoleNav() {
  const user = await getCurrentUser();
  if (!user) return <NavLinks />;
  if (!user.isTeacher) {
    const courses = await getStudentCourses(user.id);
    // A parent in no class of their own: Home is their Family page; a student who is also a parent gets Family.
    if (user.isParent && courses.length === 0 && !user.isAdmin) return <NavLinks parentOnly />;
    return <NavLinks classes={courses.map((c) => ({ id: c.id, name: c.name }))} family={user.isParent} admin={user.isAdmin} />;
  }
  const [open, toGrade] = await Promise.all([getClassChoices(user.id), getWorkToGrade()]);
  const waiting = waitingBy(toGrade ?? [], "courseId");
  const thisYear = schoolYearFor(new Date());
  const classes = open
    .filter((c) => c.schoolYear === thisYear)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.name, toGrade: waiting[c.id] }));
  return <NavLinks teacher classes={classes} admin={user.isAdmin} family={user.isParent} />;
}

function UserCardSkeleton() {
  return (
    <div className="border-t border-white/30 px-6 py-4" aria-hidden="true">
      <div className="flex items-center gap-3">
        <span className="size-9 rounded-full bg-white/20" />
        <span className="h-3 w-28 rounded bg-white/20" />
      </div>
    </div>
  );
}

function Menu() {
  return (
    <>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-3">
        <Suspense fallback={<NavPlaceholder />}>
          <RoleNav />
        </Suspense>
      </nav>
      <Suspense fallback={<UserCardSkeleton />}>
        <UserCard />
      </Suspense>
    </>
  );
}

/**
 * App navigation (docs/ux-principles.md §11): a navy menu at the left on
 * computers; on smaller screens a navy bar whose menu button opens the same
 * menu. Hidden in practice and assessments (data-focus-page).
 */
export function Sidebar() {
  return (
    <>
      {/* Small screens: the bar */}
      <header className="app-nav bg-navy lg:hidden sideways:h-0 print:hidden">
        <div className="flex h-14 items-center gap-1 px-2 sm:px-4">
          <PhoneMenu>
            <Menu />
          </PhoneMenu>
          <div className="sideways:hidden">
            <Logo onDark />
          </div>
        </div>
      </header>

      {/* Computers: always there */}
      <aside className="app-nav hidden bg-navy lg:fixed lg:inset-y-0 lg:z-30 lg:flex lg:w-58 lg:flex-col print:hidden">
        <div className="flex h-16 items-center px-6">
          <Logo onDark />
        </div>
        <Menu />
      </aside>
    </>
  );
}
