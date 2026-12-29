"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { NewsButton } from "@/app/ui/news/news-button";
import { RecentButton, RecentLinks } from "@/app/ui/recent";
import { ClassesButton } from "@/app/ui/slim-menu";
import { ToGradeCount, useToGrade } from "@/app/ui/to-grade-count";
import { menuItemClass } from "@/app/ui/nav-item-class";
import { ClassesIcon, DashboardIcon, LibraryIcon, ObserversIcon, ReportsIcon } from "@/app/ui/icons";
import { OBSERVED_CLASSES, OBSERVERS } from "@/lib/paths";
import { menuUnder } from "@/lib/way";
import { useClassHere } from "@/app/ui/way";

type NavItem = {
  label: string;
  /** Items without an href are shown but not yet navigable. */
  href?: string;
  icon: React.ComponentType<{ className?: string }>;
  teacherOnly?: boolean;
  /** What students see instead of `label`. */
  studentLabel?: string;
};

// Practice and skills live inside each class now (docs/redesign-phase-3-plan.md §4).
// Labs too (phase 7): teachers add them from a class, and students do the ones
// they're assigned, from Home and their class.
const navItems: NavItem[] = [
  { label: "Home", href: "/", icon: DashboardIcon },
  { label: "My Classes", studentLabel: "Classes", href: "/classes", icon: ClassesIcon },
  // Lessons and labs to add to a class (docs/library-design.md). Never for students.
  { label: "Library", href: "/library", icon: LibraryIcon, teacherOnly: true },
  { label: "Reports", icon: ReportsIcon, teacherOnly: true },
];

// For someone who is an observer too (a parent, a guardian, a tutor) beside
// their own classes.
const familyItem: NavItem = { label: "Students", href: "/family", icon: ClassesIcon };
// All an observer in no class of their own sees: Home, and their student's classes.
const observerItems: NavItem[] = [
  { label: "Home", href: "/", icon: DashboardIcon },
  { label: "Classes", href: OBSERVED_CLASSES, icon: ClassesIcon },
];
// The school office (docs/observers-design.md), and admins.
const officeItem: NavItem = { label: "Observers", href: OBSERVERS, icon: ObserversIcon };
// For admins: the school's teachers and invitations (docs/roles-design.md §2).
const adminItem: NavItem = { label: "Admin", href: "/admin", icon: ReportsIcon };

/** Listed under My Classes: a teacher's open classes this school year, or a student's current classes. */
export type NavClass = { id: string; name: string; toGrade?: number };

function isActive(href: string | undefined, pathname: string | null, teacher = false): boolean {
  if (!href || !pathname) return false;
  // Pages whose address doesn't say: a quiz is in Classes, "Needs attention" is Home's.
  const under = menuUnder(pathname, teacher);
  if (under) return href === under;
  // An observer's pages: their Home is each student's page, and Classes the pages inside it.
  if (href === OBSERVED_CLASSES) return /^\/family\/([^/]+\/)?classes(\/|$)/.test(pathname);
  if (href === "/" && pathname.startsWith("/family")) return !isActive(OBSERVED_CLASSES, pathname);
  return href === pathname || (href !== "/" && pathname.startsWith(`${href}/`));
}

function NavLink({
  item,
  pathname,
  teacher,
  slim,
  classes = [],
}: {
  item: NavItem;
  pathname: string | null;
  teacher: boolean;
  slim: boolean;
  /** Slim: My Classes opens these beside the menu. */
  classes?: NavClass[];
}) {
  const Icon = item.icon;
  const active = isActive(item.href, pathname, teacher);
  const tour = `nav-${item.label.toLowerCase().replace(/\s+/g, "-")}`;
  const label = teacher ? item.label : (item.studentLabel ?? item.label);

  if (!item.href) {
    return (
      <span
        aria-disabled="true"
        title="Coming soon"
        data-tour={tour}
        className={`${menuItemClass(slim, false)} cursor-default`}
      >
        <Icon className="size-5 shrink-0" />
        {label}
      </span>
    );
  }

  if (slim && item.href === "/classes" && classes.length > 0) {
    return (
      <ClassesButton
        title={teacher ? "My classes" : "Your classes"}
        listLabel={classesLabel(teacher)}
        classes={classes}
        active={active}
        className={menuItemClass(slim, active)}
      >
        <Icon className="size-5 shrink-0" />
        {label}
      </ClassesButton>
    );
  }

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      data-tour={tour}
      className={menuItemClass(slim, active)}
    >
      <Icon className="size-5 shrink-0" />
      {/* "Observers" is as wide as the narrow menu. */}
      <span className={slim && label.length > 8 ? "-mx-1 tracking-tighter" : undefined}>{label}</span>
    </Link>
  );
}

const classesLabel = (teacher: boolean) => (teacher ? "This year's classes" : "Your classes");

function ClassLinks({ classes, pathname, label }: { classes: NavClass[]; pathname: string | null; label: string }) {
  const toGrade = useToGrade(Object.fromEntries(classes.map((c) => [c.id, c.toGrade ?? 0])));
  const classHere = useClassHere();
  return (
    <ul aria-label={label} className="mt-1 mb-2 ml-3 space-y-0.5">
      {classes.map((c) => {
        const href = `/classes/${c.id}`;
        const active = c.id === classHere || pathname === href || Boolean(pathname?.startsWith(`${href}/`));
        return (
          <li key={c.id}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-10 items-center border-l-4 pr-2 pl-4 text-sm ${
                active ? "border-greenline font-bold text-white" : "border-transparent text-white hover:bg-white/14 hover:text-white"
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <ToGradeCount count={toGrade[c.id]} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NavItems({
  pathname,
  slim,
  teacher,
  classes,
  family = false,
  parentOnly = false,
  admin = false,
  office = false,
  officeOnly = false,
}: {
  pathname: string | null;
  slim: boolean;
  teacher: boolean;
  classes: NavClass[];
  family?: boolean;
  parentOnly?: boolean;
  admin?: boolean;
  office?: boolean;
  officeOnly?: boolean;
}) {
  const items = [
    ...(officeOnly ? [] : parentOnly ? observerItems : navItems.filter((item) => teacher || !item.teacherOnly)),
    ...(family && !parentOnly ? [familyItem] : []),
    ...(office ? [officeItem] : []),
    ...(admin ? [adminItem] : []),
  ];
  return (
    <>
      {items.map((item) => (
        <div key={item.label}>
          <NavLink item={item} pathname={pathname} teacher={teacher} slim={slim} classes={classes} />
          {!slim && item.href === "/classes" && classes.length > 0 && (
            <ClassLinks classes={classes} pathname={pathname} label={classesLabel(teacher)} />
          )}
          {/* The last pages opened, to go straight back to one (docs/wayfinding-design.md §4). */}
          {(item.href === "/classes" || item.href === OBSERVED_CLASSES) &&
            (slim ? (
              <div className="mt-2">
                <RecentButton className={menuItemClass(true, false)} />
              </div>
            ) : (
              <RecentLinks className={menuItemClass(false, false)} />
            ))}
          {/* On phones it's the bell in the bar. */}
          {slim && item.href === "/classes" && (
            <div className="mt-2">
              <NewsButton className={menuItemClass(true, false)} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

type ItemsProps = { slim: boolean; teacher: boolean; classes: NavClass[]; family: boolean; parentOnly: boolean; admin: boolean; office: boolean; officeOnly: boolean };

function CurrentNavItems(props: ItemsProps) {
  return <NavItems {...props} pathname={usePathname()} />;
}

/**
 * What the navigation shows while the role is still loading: only what
 * everyone has (Home), then a grey bar where the classes link will go,
 * so nothing appears and then disappears. Slim: the square keeps to the top, as
 * in menuItemClass: centered, it moved up 10px when the bar under it arrived.
 */
export function NavPlaceholder({ slim = false }: { slim?: boolean }) {
  return (
    <>
      <NavLink item={navItems[0]} pathname={null} teacher={false} slim={slim} />
      <span
        aria-hidden="true"
        data-testid="nav-placeholder"
        className={slim ? "flex min-h-13 flex-col items-center gap-2 py-1.5" : "flex min-h-11 items-center gap-3 px-3"}
      >
        <span className="size-5 shrink-0 rounded bg-white/20" />
        <span className={`h-3 ${slim ? "w-12" : "w-24"} rounded bg-white/20`} />
      </span>
    </>
  );
}

/**
 * Main navigation links; `teacher` adds the teacher-only items; `classes` are listed under My Classes
 * (Classes for students).
 * On dynamic routes the pathname is only known at request time, so the
 * prerendered shell shows the links without an active item.
 */
export function NavLinks({
  slim = false,
  teacher = false,
  classes = [],
  family = false,
  parentOnly = false,
  admin = false,
  office = false,
  officeOnly = false,
}: {
  /** The narrow menu on computers. */
  slim?: boolean;
  teacher?: boolean;
  classes?: NavClass[];
  /** Adds Admin. */
  admin?: boolean;
  /** Adds Students (a student who is also an observer). */
  family?: boolean;
  /** Only an observer's own Home and Classes (in no class of their own). */
  parentOnly?: boolean;
  /** Adds Observers, the school office's page. */
  office?: boolean;
  /** Only that (office staff with no class of their own). */
  officeOnly?: boolean;
}) {
  const props = { slim, teacher, classes, family, parentOnly, admin, office, officeOnly };
  return (
    <Suspense fallback={<NavItems {...props} pathname={null} />}>
      <CurrentNavItems {...props} />
    </Suspense>
  );
}
