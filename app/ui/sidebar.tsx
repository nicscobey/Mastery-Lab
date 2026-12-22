import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/app/ui/logo";
import { NavLinks, NavPlaceholder } from "@/app/ui/nav-link";
import { getCurrentUser } from "@/lib/auth";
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
    <div className="border-t border-slate-200 px-4 py-4">
      <Link
        href="/profile"
        title="Your profile"
        data-tour="nav-profile"
        className="flex items-center gap-3 rounded-md px-2 py-1 hover:bg-slate-50"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-medium text-slate-700">
          {initials}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">
            {user.displayName}
          </p>
          <p className="truncate text-xs text-slate-500">{roleLabel(user)}</p>
        </div>
      </Link>
      <SignOutButton className="mt-3 w-full px-2 py-1.5 text-left" />
    </div>
  );
}

async function CompactSignOut() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-1">
      <Link
        href="/profile"
        data-tour="nav-profile"
        className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      >
        Profile
      </Link>
      <SignOutButton className="px-3 py-1.5" />
    </div>
  );
}

// The role comes from the session, so the role-specific links stream in; the
// shell shows only Home and grey bars (NavPlaceholder), never a role's links. Teachers also get this school year's
// open classes under My Classes, students their current classes under Classes
// (large screens).
async function RoleNav({ compact = false }: { compact?: boolean }) {
  const user = await getCurrentUser();
  if (!user) return <NavLinks compact={compact} />;
  if (!user.isTeacher) {
    const courses = await getStudentCourses(user.id);
    // A parent in no class of their own: Home is their Family page; a student who is also a parent gets Family.
    if (user.isParent && courses.length === 0 && !user.isAdmin) return <NavLinks compact={compact} parentOnly />;
    if (compact) return <NavLinks compact family={user.isParent} admin={user.isAdmin} />;
    return <NavLinks classes={courses.map((c) => ({ id: c.id, name: c.name }))} family={user.isParent} admin={user.isAdmin} />;
  }
  if (compact) return <NavLinks compact teacher admin={user.isAdmin} family={user.isParent} />;
  const open = await getClassChoices(user.id);
  const thisYear = schoolYearFor(new Date());
  const classes = open
    .filter((c) => c.schoolYear === thisYear)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.name }));
  return <NavLinks teacher classes={classes} admin={user.isAdmin} family={user.isParent} />;
}

function UserCardSkeleton() {
  return (
    <div className="border-t border-slate-200 px-6 py-4" aria-hidden="true">
      <div className="flex items-center gap-3">
        <span className="size-9 rounded-full bg-slate-100" />
        <span className="h-3 w-28 rounded bg-slate-100" />
      </div>
    </div>
  );
}

/**
 * App navigation. Renders a fixed sidebar on large screens and a compact
 * top bar with horizontally scrollable links on smaller screens.
 */
export function Sidebar() {
  return (
    <>
      {/* Small screens: top bar */}
      <header className="border-b border-slate-200 bg-white lg:hidden print:hidden">
        <div className="flex h-14 items-center justify-between px-4 sm:px-6">
          <Logo />
          <Suspense fallback={null}>
            <CompactSignOut />
          </Suspense>
        </div>
        <nav
          aria-label="Main"
          className="flex gap-1 overflow-x-auto px-3 pb-2 sm:px-5"
        >
          <Suspense fallback={<NavPlaceholder compact />}>
            <RoleNav compact />
          </Suspense>
        </nav>
      </header>

      {/* Large screens: fixed sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white print:hidden">
        <div className="flex h-16 items-center px-6">
          <Logo />
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1 px-3 py-4">
          <Suspense fallback={<NavPlaceholder />}>
            <RoleNav />
          </Suspense>
        </nav>
        <Suspense fallback={<UserCardSkeleton />}>
          <UserCard />
        </Suspense>
      </aside>
    </>
  );
}
