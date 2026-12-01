"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import {
  ClassesIcon,
  DashboardIcon,
  QuestionBankIcon,
  ReportsIcon,
  ReviewsIcon,
} from "@/app/ui/icons";

type NavItem = {
  label: string;
  /** Items without an href are shown but not yet navigable. */
  href?: string;
  icon: React.ComponentType<{ className?: string }>;
};

const navItems: NavItem[] = [
  { label: "Dashboard", href: "/", icon: DashboardIcon },
  { label: "My Classes", href: "/classes", icon: ClassesIcon },
  { label: "Reviews", href: "/reviews", icon: ReviewsIcon },
  { label: "Question Bank", href: "/question-bank", icon: QuestionBankIcon },
  { label: "Reports", icon: ReportsIcon },
];

function isActive(href: string | undefined, pathname: string | null) {
  if (!href || !pathname) return false;
  return href === pathname || (href !== "/" && pathname.startsWith(`${href}/`));
}

function NavLink({
  item,
  compact,
  pathname,
}: {
  item: NavItem;
  compact: boolean;
  pathname: string | null;
}) {
  const Icon = item.icon;
  const active = isActive(item.href, pathname);
  const base = `flex shrink-0 items-center gap-3 rounded-md text-sm font-medium transition-colors ${
    compact ? "px-3 py-1.5" : "px-3 py-2"
  }`;

  if (!item.href) {
    return (
      <span
        aria-disabled="true"
        title="Coming soon"
        className={`${base} cursor-default text-slate-400`}
      >
        <Icon className="size-5 shrink-0" />
        {item.label}
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`${base} ${
        active
          ? "bg-indigo-50 text-indigo-700"
          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      }`}
    >
      <Icon className="size-5 shrink-0" />
      {item.label}
    </Link>
  );
}

function NavItems({ compact, pathname }: { compact: boolean; pathname: string | null }) {
  return (
    <>
      {navItems.map((item) => (
        <NavLink key={item.label} item={item} compact={compact} pathname={pathname} />
      ))}
    </>
  );
}

function CurrentNavItems({ compact }: { compact: boolean }) {
  return <NavItems compact={compact} pathname={usePathname()} />;
}

/**
 * Main navigation links; `compact` renders the small-screen variant.
 * On dynamic routes the pathname is only known at request time, so the
 * prerendered shell shows the links without an active item.
 */
export function NavLinks({ compact = false }: { compact?: boolean }) {
  return (
    <Suspense fallback={<NavItems compact={compact} pathname={null} />}>
      <CurrentNavItems compact={compact} />
    </Suspense>
  );
}
