"use client";

import Link from "next/link";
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
  { label: "My Classes", icon: ClassesIcon },
  { label: "Reviews", icon: ReviewsIcon },
  { label: "Question Bank", icon: QuestionBankIcon },
  { label: "Reports", icon: ReportsIcon },
];

function NavLink({ item, compact }: { item: NavItem; compact: boolean }) {
  const pathname = usePathname();
  const Icon = item.icon;
  const active = item.href === pathname;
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

/** Main navigation links; `compact` renders the small-screen variant. */
export function NavLinks({ compact = false }: { compact?: boolean }) {
  return (
    <>
      {navItems.map((item) => (
        <NavLink key={item.label} item={item} compact={compact} />
      ))}
    </>
  );
}
