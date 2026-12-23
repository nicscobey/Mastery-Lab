"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

// The lists that open beside the slim menu on computers (docs/ux-principles.md
// §11): a teacher's or student's classes, and the person's own menu. They open
// on a press, float over the page, and close with Escape, a press outside, or
// a choice.

/** Open or closed, with where the list goes: level with its button, but always wholly on the screen. */
function useSideList(from: "top" | "bottom") {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState(0);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const toggle = () => {
    setTop(Math.max(8, (button.current?.getBoundingClientRect().top ?? 0) - 44));
    setOpen(!open);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const rows = [...(box.current?.querySelectorAll<HTMLElement>("[data-side-list] :is(a, button)") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[at === -1 ? (step === 1 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length]?.focus();
  };
  const place: React.CSSProperties = from === "top" ? { top, maxHeight: `calc(100dvh - ${top}px - 0.5rem)` } : { bottom: "0.5rem" };
  return { box, button, id, open, setOpen, toggle, onKeyDown, place };
}

const rowClass = "flex min-h-11 items-center border-l-4 py-1.5 pr-4 pl-3.5 text-sm hover:bg-gray";

/** My Classes: a button that opens the classes beside the menu. */
export function ClassesButton({
  label,
  title,
  listLabel,
  classes,
  active,
  className,
  children,
}: {
  label: string;
  /** Over the list. */
  title: string;
  listLabel: string;
  classes: { id: string; name: string }[];
  active: boolean;
  className: string;
  children: React.ReactNode;
}) {
  const s = useSideList("top");
  const pathname = usePathname();
  return (
    <div ref={s.box} onKeyDown={s.onKeyDown}>
      <button
        ref={s.button}
        type="button"
        aria-expanded={s.open}
        aria-controls={s.id}
        aria-current={active ? "true" : undefined}
        data-tour="nav-my-classes"
        onClick={s.toggle}
        className={className}
      >
        {children}
        {label}
      </button>
      <div id={s.id} hidden={!s.open} className="class-list" style={s.place} data-side-list data-testid="class-list">
        <p className="border-b-2 border-greenline px-4.5 py-3 text-base font-bold text-navy">{title}</p>
        <ul aria-label={listLabel} className="py-1.5">
          {classes.map((c) => {
            const href = `/classes/${c.id}`;
            const here = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <li key={c.id}>
                <Link
                  href={href}
                  aria-current={here ? "page" : undefined}
                  onClick={() => s.setOpen(false)}
                  className={`${rowClass} ${here ? "border-greenline bg-gray font-bold text-navy" : "border-transparent text-ink"}`}
                >
                  <span className="min-w-0 break-words">{c.name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-slate-200 py-1.5">
          <Link href="/classes" onClick={() => s.setOpen(false)} className={`${rowClass} border-transparent font-medium text-navy underline underline-offset-3`}>
            See all classes
          </Link>
        </div>
      </div>
    </div>
  );
}

/** The person's name at the bottom of the menu: opens Your profile and Sign out. */
export function PersonButton({ name, role, children }: { name: string; role: string; children: React.ReactNode }) {
  const s = useSideList("bottom");
  return (
    <div ref={s.box} onKeyDown={s.onKeyDown}>
      <button
        ref={s.button}
        type="button"
        aria-expanded={s.open}
        aria-controls={s.id}
        title={name}
        data-tour="nav-profile"
        onClick={s.toggle}
        className="flex min-h-11 w-full items-center justify-center rounded-lg px-1 py-1.5 text-center text-[13px] leading-tight font-semibold text-white hover:bg-white/14"
      >
        <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{name}</span>
      </button>
      <div id={s.id} hidden={!s.open} className="class-list" style={s.place} data-side-list data-testid="person-menu">
        <div className="border-b-2 border-greenline px-4.5 py-3">
          <p className="text-base font-bold break-words text-navy">{name}</p>
          <p className="text-xs text-slate-500">{role}</p>
        </div>
        <div className="py-1.5">
          <Link href="/profile" onClick={() => s.setOpen(false)} className={`${rowClass} border-transparent text-ink`}>
            Your profile
          </Link>
          {children}
        </div>
      </div>
    </div>
  );
}
