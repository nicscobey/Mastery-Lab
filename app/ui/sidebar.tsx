import Link from "next/link";
import { NavLinks } from "@/app/ui/nav-link";
import { teacher } from "@/lib/sample-data";

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-semibold text-white">
        M
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-slate-900">
        Mastery Lab
      </span>
    </Link>
  );
}

/**
 * App navigation. Renders a fixed sidebar on large screens and a compact
 * top bar with horizontally scrollable links on smaller screens.
 */
export function Sidebar() {
  const initials = `${teacher.firstName[0]}${teacher.lastName[0]}`;

  return (
    <>
      {/* Small screens: top bar */}
      <header className="border-b border-slate-200 bg-white lg:hidden">
        <div className="flex h-14 items-center px-4 sm:px-6">
          <Logo />
        </div>
        <nav
          aria-label="Main"
          className="flex gap-1 overflow-x-auto px-3 pb-2 sm:px-5"
        >
          <NavLinks compact />
        </nav>
      </header>

      {/* Large screens: fixed sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="flex h-16 items-center px-6">
          <Logo />
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1 px-3 py-4">
          <NavLinks />
        </nav>
        <div className="flex items-center gap-3 border-t border-slate-200 px-6 py-4">
          <span className="flex size-9 items-center justify-center rounded-full bg-slate-100 text-sm font-medium text-slate-700">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">
              {teacher.firstName} {teacher.lastName}
            </p>
            <p className="truncate text-xs text-slate-500">{teacher.school}</p>
          </div>
        </div>
      </aside>
    </>
  );
}
