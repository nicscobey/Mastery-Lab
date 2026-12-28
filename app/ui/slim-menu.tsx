"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ToGradeCount, useToGrade } from "@/app/ui/to-grade-count";
import { useClassHere } from "@/app/ui/way";

// The lists that open beside the slim menu on computers (docs/ux-principles.md
// §11): a teacher's or student's classes, and the person's own menu. They open
// on a press, float over the page, and close with Escape, a press outside, or
// a choice.

/** A button in the slim menu and the list it opens: level with the button (or at the bottom), always wholly on the screen. */
export function SideList({
  from,
  button: { className, children: words, ...rest },
  testId,
  onlyOpen = false,
  children,
}: {
  from: "top" | "bottom";
  button: { className: string; children: React.ReactNode; title?: string; "aria-current"?: "true"; "data-tour": string };
  testId: string;
  /** Its rows are in the page only while it's open. */
  onlyOpen?: boolean;
  children: React.ReactNode;
}) {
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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const rows = [...(box.current?.querySelectorAll<HTMLElement>("[data-side-list] :is(a, button)") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[at === -1 ? (step === 1 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length]?.focus();
  };

  return (
    <div ref={box} onKeyDown={onKeyDown}>
      <button
        {...rest}
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        className={className}
        onClick={() => {
          setTop(Math.max(8, (button.current?.getBoundingClientRect().top ?? 0) - 44));
          setOpen(!open);
          // Safari doesn't focus a pressed button; the keys work from it.
          button.current?.focus();
        }}
      >
        {words}
      </button>
      <div
        id={id}
        hidden={!open}
        className="class-list"
        style={from === "top" ? { top, maxHeight: `calc(100dvh - ${top}px - 0.5rem - var(--student-bar, 0px))` } : { bottom: "calc(0.5rem + var(--student-bar, 0px))", maxHeight: "calc(100dvh - 1rem - var(--student-bar, 0px))" }}
        data-side-list
        data-testid={testId}
        // Choosing a link closes the list.
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        {(open || !onlyOpen) && children}
      </div>
    </div>
  );
}

export const rowClass = "flex min-h-11 items-center border-l-4 py-1.5 pr-4 pl-3.5 text-sm hover:bg-gray";

/** My Classes: a button that opens the classes beside the menu. */
export function ClassesButton({
  title,
  listLabel,
  classes,
  active,
  className,
  children,
}: {
  /** Over the list. */
  title: string;
  listLabel: string;
  classes: { id: string; name: string; toGrade?: number }[];
  active: boolean;
  className: string;
  /** The button's icon and word. */
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const classHere = useClassHere();
  const toGrade = useToGrade(Object.fromEntries(classes.map((c) => [c.id, c.toGrade ?? 0])));
  return (
    <SideList
      from="top"
      testId="class-list"
      button={{ className, children, "aria-current": active ? "true" : undefined, "data-tour": "nav-my-classes" }}
    >
      <p className="border-b-2 border-greenline px-4.5 py-3 text-base font-bold text-navy">{title}</p>
      <ul aria-label={listLabel} className="py-1.5">
        {classes.map((c) => {
          const href = `/classes/${c.id}`;
          const here = c.id === classHere || pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={c.id}>
              <Link
                href={href}
                aria-current={here ? "page" : undefined}
                className={`${rowClass} ${here ? "border-greenline bg-gray font-bold text-navy" : "border-transparent text-ink"}`}
              >
                <span className="min-w-0 flex-1 pr-2 break-words">{c.name}</span>
                <ToGradeCount count={toGrade[c.id]} />
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-slate-200 py-1.5">
        <Link href="/classes" className={`${rowClass} border-transparent font-medium text-navy underline underline-offset-3`}>
          See all classes
        </Link>
      </div>
    </SideList>
  );
}

/** The person's name at the bottom of the menu: opens Your profile and Sign out. */
export function PersonButton({ name, role, children }: { name: string; role: string; children: React.ReactNode }) {
  return (
    <SideList
      from="bottom"
      testId="person-menu"
      button={{
        className:
          "flex min-h-11 w-full items-center justify-center rounded-lg px-1 py-1.5 text-center text-[13px] leading-tight font-semibold text-white hover:bg-white/14",
        children: <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{name}</span>,
        title: name,
        "data-tour": "nav-profile",
      }}
    >
      <div className="border-b-2 border-greenline px-4.5 py-3">
        <p className="text-base font-bold break-words text-navy">{name}</p>
        <p className="text-xs text-slate-500">{role}</p>
      </div>
      <div className="py-1.5">
        <Link href="/profile" className={`${rowClass} border-transparent text-ink`}>
          Your profile
        </Link>
        {children}
      </div>
    </SideList>
  );
}
