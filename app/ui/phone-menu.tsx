"use client";

import { useRef } from "react";
import { CloseIcon } from "@/app/ui/pop-up";

/**
 * The menu button on phones and tablets, and the menu it opens from the left.
 * A native dialog: Escape and the browser's own focus handling come with it.
 * Choosing a link closes it.
 */
export function PhoneMenu({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => ref.current?.close();
  return (
    <>
      <button
        type="button"
        aria-label="Menu"
        aria-haspopup="dialog"
        data-tour="menu-button"
        onClick={() => ref.current?.showModal()}
        className="flex size-11 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/14 sideways:text-navy sideways:hover:bg-gray sideways:absolute sideways:top-1 sideways:left-2 sideways:z-30"
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <path d="M4 6.5h16M4 12h16M4 17.5h16" />
        </svg>
      </button>
      <dialog
        ref={ref}
        aria-label="Menu"
        data-testid="phone-menu"
        className="side-menu"
        onClick={(e) => {
          // A press on a link or Help, or outside the menu.
          if (e.target === ref.current || (e.target as HTMLElement).closest("a, [data-closes-menu]")) close();
        }}
      >
        <div className="flex min-h-full flex-col">
          <div className="flex items-center justify-between pt-1.5 pr-2 pl-6">
            <span className="text-lg font-bold text-white">STEMwise</span>
            <button type="button" aria-label="Close menu" onClick={close} className="pop-up-close">
              <CloseIcon />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
