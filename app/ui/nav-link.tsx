"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { ClassesIcon, DashboardIcon, FamilyIcon, LabsIcon, ReportsIcon } from "@/app/ui/icons";

type NavItem = {
  label: string;
  /** Items without an href are shown but not yet navigable. */
  href?: string;
  icon: React.ComponentType<{ className?: string }>;
  teacherOnly?: boolean;
  studentOnly?: boolean;
  /** What students see instead of `label`. */
  studentLabel?: string;
};

// Practice and skills live inside each class now (docs/redesign-phase-3-plan.md §4).
// Labs moved into units (phase 7): teachers add them from a class; students
// keep Labs for free play.
const navItems: NavItem[] = [
  { label: "Home", href: "/", icon: DashboardIcon },
  { label: "My Classes", studentLabel: "Classes", href: "/classes", icon: ClassesIcon },
  { label: "Labs", href: "/labs", icon: LabsIcon, studentOnly: true },
  { label: "Reports", icon: ReportsIcon, teacherOnly: true },
];

// For a student who is also a parent (docs/roles-design.md §3). A parent in no
// class of their own sees only Home, which is their Family page.
const familyItem: NavItem = { label: "Family", href: "/family", icon: FamilyIcon };
// For admins: the school's teachers and invitations (docs/roles-design.md §2).
const adminItem: NavItem = { label: "Admin", href: "/admin", icon: ReportsIcon };

/** Listed under My Classes: a teacher's open classes this school year, or a student's current classes. */
export type NavClass = { id: string; name: string };

function isActive(href: string | undefined, pathname: string | null) {
  if (!href || !pathname) return false;
  return href === pathname || (href !== "/" && pathname.startsWith(`${href}/`));
}

function NavLink({
  item,
  compact,
  pathname,
  teacher,
}: {
  item: NavItem;
  compact: boolean;
  pathname: string | null;
  teacher: boolean;
}) {
  const Icon = item.icon;
  const active = isActive(item.href, pathname);
  const tour = `nav-${item.label.toLowerCase().replace(/\s+/g, "-")}`;
  const label = teacher ? item.label : (item.studentLabel ?? item.label);
  const base = `flex shrink-0 items-center gap-3 rounded-md text-sm font-medium transition-colors ${
    compact ? "px-3 py-1.5" : "px-3 py-2"
  }`;

  if (!item.href) {
    return (
      <span
        aria-disabled="true"
        title="Coming soon"
        data-tour={tour}
        className={`${base} cursor-default text-slate-400`}
      >
        <Icon className="size-5 shrink-0" />
        {label}
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      data-tour={tour}
      className={`${base} ${
        active
          ? "bg-brand-50 text-brand-700"
          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      }`}
    >
      <Icon className="size-5 shrink-0" />
      {label}
    </Link>
  );
}

function ClassLinks({ classes, pathname, label }: { classes: NavClass[]; pathname: string | null; label: string }) {
  return (
    <ul aria-label={label} className="mb-1 ml-8 space-y-0.5 border-l border-slate-200 pl-2">
      {classes.map((c) => {
        const href = `/classes/${c.id}`;
        const active = pathname === href || Boolean(pathname?.startsWith(`${href}/`));
        return (
          <li key={c.id}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`block truncate rounded-md px-2 py-1 text-sm ${
                active ? "font-medium text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {c.name}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NavItems({
  compact,
  pathname,
  teacher,
  classes,
  family = false,
  parentOnly = false,
  admin = false,
}: {
  compact: boolean;
  pathname: string | null;
  teacher: boolean;
  classes: NavClass[];
  family?: boolean;
  parentOnly?: boolean;
  admin?: boolean;
}) {
  const items = [
    ...(parentOnly ? [navItems[0]] : navItems.filter((item) => (teacher ? !item.studentOnly : !item.teacherOnly))),
    ...(family && !parentOnly ? [familyItem] : []),
    ...(admin ? [adminItem] : []),
  ];
  return (
    <>
      {items.map((item) => (
        <div key={item.label} className={compact ? "contents" : undefined}>
          <NavLink item={item} compact={compact} pathname={pathname} teacher={teacher} />
          {!compact && item.href === "/classes" && classes.length > 0 && (
            <ClassLinks classes={classes} pathname={pathname} label={teacher ? "This year's classes" : "Your classes"} />
          )}
        </div>
      ))}
    </>
  );
}

type ItemsProps = { compact: boolean; teacher: boolean; classes: NavClass[]; family: boolean; parentOnly: boolean; admin: boolean };

function CurrentNavItems(props: ItemsProps) {
  return <NavItems {...props} pathname={usePathname()} />;
}

/**
 * What the navigation shows while the role is still loading: only what
 * everyone has (Home), then grey bars where the role's own links will go,
 * so nothing appears and then disappears (a student-only link like Labs
 * used to flash on teacher pages). Teachers and students both have two
 * more links, so the bars keep the same height.
 */
export function NavPlaceholder({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <NavLink item={navItems[0]} compact={compact} pathname={null} teacher={false} />
      {[0, 1].map((i) => (
        <span
          key={i}
          aria-hidden="true"
          data-testid="nav-placeholder"
          className={`flex shrink-0 items-center gap-3 rounded-md ${compact ? "px-3 py-1.5" : "px-3 py-2"}`}
        >
          <span className="size-5 shrink-0 rounded bg-slate-100" />
          <span className={`h-3 rounded bg-slate-100 ${compact ? "w-12" : "w-24"}`} />
        </span>
      ))}
    </>
  );
}

/**
 * Main navigation links; `compact` renders the small-screen variant and
 * `teacher` adds the teacher-only items; `classes` are listed under My Classes
 * (Classes for students; large screens only).
 * On dynamic routes the pathname is only known at request time, so the
 * prerendered shell shows the links without an active item.
 */
export function NavLinks({
  compact = false,
  teacher = false,
  classes = [],
  family = false,
  parentOnly = false,
  admin = false,
}: {
  compact?: boolean;
  teacher?: boolean;
  classes?: NavClass[];
  /** Adds Admin. */
  admin?: boolean;
  /** Adds Family (a student who is also a parent). */
  family?: boolean;
  /** Only Home (a parent in no class of their own). */
  parentOnly?: boolean;
}) {
  const props = { compact, teacher, classes, family, parentOnly, admin };
  return (
    <Suspense fallback={<NavItems {...props} pathname={null} />}>
      <CurrentNavItems {...props} />
    </Suspense>
  );
}
