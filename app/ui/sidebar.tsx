import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/app/ui/logo";
import { SchoolMark } from "@/app/ui/school-mark";
import { SchoolsMenu } from "@/app/ui/schools-menu";
import { PhoneMenu } from "@/app/ui/phone-menu";
import { NavLinks, NavPlaceholder } from "@/app/ui/nav-link";
import { menuItemClass } from "@/app/ui/nav-item-class";
import { HelpButton, type HelpPerson } from "@/app/ui/help/help-button";
import { HelpRow } from "@/app/ui/help/help-row";
import { NewsButton } from "@/app/ui/news/news-button";
import { PersonButton } from "@/app/ui/slim-menu";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { SchoolIcon } from "@/app/ui/icons";
import { STAFF } from "@/lib/paths";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { getMenuClasses } from "@/lib/class-staff-data";
import { hasSchoolMenu, lookFor } from "@/lib/schools";
import { getMySchools } from "@/lib/schools-data";
import { getStudentCourses } from "@/lib/student-pages-data";
import { formatSchoolYear, schoolYearFor } from "@/lib/school-year";
import { SignOutButton } from "@/app/ui/sign-out-button";

function roleLabel(user: { isAdmin: boolean; isTeacher: boolean; isParent: boolean; isOffice: boolean }) {
  if (user.isTeacher) return "Teacher";
  if (user.isAdmin) return "Admin";
  if (user.isOffice) return "School office";
  if (user.isParent) return "Observer";
  return "Student";
}

// Reads the session, so it always renders inside <Suspense>.
async function UserCard({ slim, staff }: { slim: boolean; staff: boolean }) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (slim) {
    return (
      <div className="mx-1.5 border-t border-white py-2">
        <PersonButton name={user.displayName} role={staff ? "STEMwise staff" : roleLabel(user)}>
          <SignOutButton className="min-h-11 w-full px-4.5 text-left text-ink hover:bg-gray" />
        </PersonButton>
      </div>
    );
  }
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
          <p className="truncate text-xs text-white">{staff ? "STEMwise staff" : roleLabel(user)}</p>
        </div>
      </Link>
      <SignOutButton className="mt-1 min-h-11 w-full rounded-lg px-3 text-left text-white hover:bg-white/14" />
    </div>
  );
}

/** In no class, not a teacher or an admin: an observer, or the school office. Null for everyone else. */
async function outsideClasses(user: CurrentUser): Promise<"observer" | "office" | null> {
  if (user.isTeacher || user.isAdmin || !(user.isParent || user.isOffice)) return null;
  if ((await getStudentCourses(user.id)).length > 0) return null;
  return user.isOffice ? "office" : "observer";
}

/** Help (docs/help-design.md): at the bottom of the menu on computers, a ? in the bar on phones. */
async function Help({ bar }: { bar: boolean }) {
  const user = await getCurrentUser();
  if (!user) return null;
  const person: HelpPerson = { id: user.id, as: user.isTeacher || user.isAdmin ? "teacher" : ((await outsideClasses(user)) ?? "student") };
  if (bar) return <HelpButton bar person={person} className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/14 sideways:hidden" />;
  return (
    <div className="px-1.5 pb-2">
      <HelpButton person={person} className={menuItemClass(true, false)} />
    </div>
  );
}

/** An observer in no class of their own has their Home: class news is there. The school office has none. */
async function PhoneNews() {
  const user = await getCurrentUser();
  if (!user) return null;
  if (await outsideClasses(user)) return null;
  return <NewsButton bar className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/14" />;
}

// The role comes from the session, so the role-specific links stream in; the
// shell shows only Home and grey bars (NavPlaceholder), never a role's links. Teachers also get this school year's
// open classes under My Classes, students their current classes under Classes
// (on computers, in a list that opens beside the menu).
async function RoleNav({ slim }: { slim: boolean }) {
  const user = await getCurrentUser();
  if (!user) return <NavLinks slim={slim} />;
  if (!user.isTeacher) {
    const courses = await getStudentCourses(user.id);
    // An observer in no class of their own has only their students' pages; a student who is also an observer gets Students too.
    if ((user.isParent || user.isOffice) && courses.length === 0 && !user.isAdmin) return <NavLinks slim={slim} parentOnly={user.isParent} office={user.isOffice} officeOnly={!user.isParent} />;
    return <NavLinks slim={slim} classes={courses.map((c) => ({ id: c.id, name: c.name }))} family={user.isParent} office={user.isOffice} admin={user.isAdmin} />;
  }
  const [open, toGrade] = await Promise.all([getMenuClasses(user.id), getWorkToGrade()]);
  const waiting = waitingBy(toGrade ?? [], "courseId");
  const thisYear = schoolYearFor(new Date());
  const classes = open
    // Next year's too, once the school adds them.
    .filter((c) => c.schoolYear >= thisYear)
    .sort((a, b) => a.schoolYear.localeCompare(b.schoolYear) || a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.schoolYear === thisYear ? c.name : `${c.name}, ${formatSchoolYear(c.schoolYear)}`, toGrade: waiting[c.id] }));
  return <NavLinks slim={slim} teacher classes={classes} admin={user.isAdmin} office={user.isOffice} family={user.isParent} />;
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

/**
 * What's at the top of the menu: the school's logo, or its list of schools for
 * someone with two or more. A school that hasn't set its look yet has STEMwise's S.
 */
async function Top({ slim, staff }: { slim: boolean; staff: boolean }) {
  const user = await getCurrentUser();
  if (!user) return <Logo onDark mark={slim} />;
  const mine = await getMySchools();
  if (mine && hasSchoolMenu(mine) && !user.isTestStudent) return <SchoolsMenu schools={mine.schools} staff={mine.staff} here={staff ? "staff" : (mine.school?.id ?? null)} slim={slim} />;
  const school = lookFor(user);
  if (!school || !(school.logo || school.color)) return <Logo onDark mark={slim} />;
  return (
    <Link href="/" className="flex min-h-11 min-w-0 items-center gap-2.5 text-white">
      <SchoolMark look={school} size={slim ? 40 : 32} />
      <span className={slim ? "sr-only" : "min-w-0 truncate text-base font-bold"}>{slim ? school.name : school.short}</span>
    </Link>
  );
}

/** `slim`: the narrow menu on computers, an icon above each word. */
function Menu({ slim = false, staff }: { slim?: boolean; staff: boolean }) {
  return (
    <>
      <nav aria-label="Main" className={`flex flex-1 flex-col overflow-y-auto ${slim ? "gap-2 px-1.5 py-1" : "gap-1 px-3 py-3"}`}>
        {staff ? (
          <Link href={STAFF} className={menuItemClass(slim, true)}>
            <SchoolIcon className="size-5 shrink-0" />
            Schools
          </Link>
        ) : (
          <Suspense fallback={<NavPlaceholder slim={slim} />}>
            <RoleNav slim={slim} />
          </Suspense>
        )}
      </nav>
      {!slim && !staff && <HelpRow />}
      {/* Help and the name arrive together: apart, the name coming second pushed Help up. */}
      <Suspense fallback={slim ? null : <UserCardSkeleton />}>
        {slim && !staff && <Help bar={false} />}
        <UserCard slim={slim} staff={staff} />
      </Suspense>
    </>
  );
}

/**
 * App navigation (docs/ux-principles.md §11): a slim navy menu at the left on
 * computers; on smaller screens a navy bar whose menu button opens the same
 * menu. Hidden in practice and assessments (data-focus-page). `staff`: on
 * STEMwise's own pages, which have only Schools.
 */
export function Sidebar({ staff = false }: { staff?: boolean }) {
  return (
    <>
      {/* Small screens: the bar */}
      <header className="app-nav border-b border-white/35 bg-navy lg:hidden sideways:h-0 sideways:border-0 print:hidden">
        <div className="flex h-14 items-center gap-1 px-2 sm:px-4">
          <PhoneMenu>
            <Menu staff={staff} />
          </PhoneMenu>
          <div className="min-w-0 sideways:hidden">
            <Suspense fallback={<div className="h-11" />}>
              <Top slim={false} staff={staff} />
            </Suspense>
          </div>
          <div className="ml-auto flex items-center">
            {!staff && (
              <Suspense fallback={null}>
                <Help bar />
                <div className="sideways:hidden">
                  <PhoneNews />
                </div>
              </Suspense>
            )}
          </div>
        </div>
      </header>

      {/* Computers: always there */}
      <aside className="app-nav hidden bg-navy lg:fixed lg:inset-y-0 lg:z-30 lg:flex lg:w-20 lg:flex-col print:hidden">
        <div className="flex min-h-18 justify-center px-1.5 py-3.5">
          <Suspense fallback={null}>
            <Top slim staff={staff} />
          </Suspense>
        </div>
        <Menu slim staff={staff} />
      </aside>
    </>
  );
}
