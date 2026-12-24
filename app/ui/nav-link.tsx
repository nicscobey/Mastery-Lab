"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { NewsButton } from "@/app/ui/news/news-button";
import { ClassesButton } from "@/app/ui/slim-menu";
import { ToGradeCount, useToGrade } from "@/app/ui/to-grade-count";
import { ClassesIcon, DashboardIcon, FamilyIcon, ReportsIcon } from "@/app/ui/icons";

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
  { label: "Reports", icon: ReportsIcon, teacherOnly: true },
];

// For a student who is also a parent (docs/roles-design.md §3). A parent in no
// class of their own sees only Home, which is their Family page.
const familyItem: NavItem = { label: "Family", href: "/family", icon: FamilyIcon };
// For admins: the school's teachers and invitations (docs/roles-design.md §2).
const adminItem: NavItem = { label: "Admin", href: "/admin", icon: ReportsIcon };

/** Listed under My Classes: a teacher's open classes this school year, or a student's current classes. */
export type NavClass = { id: string; name: string; toGrade?: number };

function isActive(href: string | undefined, pathname: string | null) {
  if (!href || !pathname) return false;
  return href === pathname || (href !== "/" && pathname.startsWith(`${href}/`));
}

/**
 * The current item is a white block with a green line at its left; the others are white words on navy.
 * Slim: the icon keeps to the top, not the middle: centered, it moved up when its word arrived a moment later.
 */
function itemClass(slim: boolean, active: boolean) {
  return `${
    slim
      ? "flex min-h-13 w-full flex-col items-center gap-1 rounded-lg border-l-4 py-1.5 pr-1 text-center text-[13px] leading-tight"
      : "flex min-h-11 items-center gap-3 rounded-lg border-l-4 pr-3 pl-2 text-base"
  } transition-colors ${active ? "border-greenline bg-white font-bold text-navy" : "border-transparent font-medium text-white hover:bg-white/14"}`;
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
  const active = isActive(item.href, pathname);
  const tour = `nav-${item.label.toLowerCase().replace(/\s+/g, "-")}`;
  const label = teacher ? item.label : (item.studentLabel ?? item.label);

  if (!item.href) {
    return (
      <span
        aria-disabled="true"
        title="Coming soon"
        data-tour={tour}
        className={`${itemClass(slim, false)} cursor-default`}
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
        className={itemClass(slim, active)}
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
      className={itemClass(slim, active)}
    >
      <Icon className="size-5 shrink-0" />
      {label}
    </Link>
  );
}

const classesLabel = (teacher: boolean) => (teacher ? "This year's classes" : "Your classes");

function ClassLinks({ classes, pathname, label }: { classes: NavClass[]; pathname: string | null; label: string }) {
  const toGrade = useToGrade(Object.fromEntries(classes.map((c) => [c.id, c.toGrade ?? 0])));
  return (
    <ul aria-label={label} className="mt-1 mb-2 ml-3 space-y-0.5">
      {classes.map((c) => {
        const href = `/classes/${c.id}`;
        const active = pathname === href || Boolean(pathname?.startsWith(`${href}/`));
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
}: {
  pathname: string | null;
  slim: boolean;
  teacher: boolean;
  classes: NavClass[];
  family?: boolean;
  parentOnly?: boolean;
  admin?: boolean;
}) {
  const items = [
    ...(parentOnly ? [navItems[0]] : navItems.filter((item) => teacher || !item.teacherOnly)),
    ...(family && !parentOnly ? [familyItem] : []),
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
          {/* On phones it's the bell in the bar. */}
          {slim && item.href === "/classes" && (
            <div className="mt-2">
              <NewsButton className={itemClass(true, false)} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

type ItemsProps = { slim: boolean; teacher: boolean; classes: NavClass[]; family: boolean; parentOnly: boolean; admin: boolean };

function CurrentNavItems(props: ItemsProps) {
  return <NavItems {...props} pathname={usePathname()} />;
}

/**
 * What the navigation shows while the role is still loading: only what
 * everyone has (Home), then a grey bar where the classes link will go,
 * so nothing appears and then disappears.
 */
export function NavPlaceholder({ slim = false }: { slim?: boolean }) {
  return (
    <>
      <NavLink item={navItems[0]} pathname={null} teacher={false} slim={slim} />
      <span
        aria-hidden="true"
        data-testid="nav-placeholder"
        className={slim ? "flex min-h-13 flex-col items-center justify-center gap-2" : "flex min-h-11 items-center gap-3 px-3"}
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
}: {
  /** The narrow menu on computers. */
  slim?: boolean;
  teacher?: boolean;
  classes?: NavClass[];
  /** Adds Admin. */
  admin?: boolean;
  /** Adds Family (a student who is also a parent). */
  family?: boolean;
  /** Only Home (a parent in no class of their own). */
  parentOnly?: boolean;
}) {
  const props = { slim, teacher, classes, family, parentOnly, admin };
  return (
    <Suspense fallback={<NavItems {...props} pathname={null} />}>
      <CurrentNavItems {...props} />
    </Suspense>
  );
}
