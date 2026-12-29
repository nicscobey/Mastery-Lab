"use client";

import Link from "next/link";
import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

// Toasts, only for bigger actions (docs/ux-principles.md §5): "Assigned to 4
// periods", "Category removed · Undo". Never for each small save: that's the
// save-status pill's job. One toast at a time; a new one replaces it. With
// Undo or a link, or more than a line to read, it stays 10 seconds, otherwise 5; hovering or focusing it keeps it.

type Toast = { id: number; message: string; /** Where to see what was done. */ link?: { href: string; label: string }; undo?: () => Promise<{ error?: string } | void> | void };

const ToastContext = createContext<((toast: Omit<Toast, "id">) => void) | null>(null);

/** Show a toast: `toast({ message, undo })`. Outside a ToastProvider it does nothing. */
export function useToast() {
  return useContext(ToastContext) ?? (() => {});
}

/** Toasts for what's inside. Inside another one it adds nothing, so a toast outlives the part of the page that showed it. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  return useContext(ToastContext) ? children : <Toasts>{children}</Toasts>;
}

function Toasts({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [held, setHeld] = useState(false);
  const next = useRef(1);

  const show = useCallback((t: Omit<Toast, "id">) => {
    setUndoing(false);
    setToast({ ...t, id: next.current++ });
  }, []);

  useEffect(() => {
    if (!toast || held || undoing) return;
    const timer = setTimeout(() => setToast(null), toast.undo || toast.link || toast.message.length > 100 ? 10_000 : 5_000);
    return () => clearTimeout(timer);
  }, [toast, held, undoing]);

  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+var(--save-bar,0px))] z-50 flex justify-center px-4"
      >
        {toast && (
          <div
            key={toast.id}
            data-testid="toast"
            className="pointer-events-auto flex max-w-md items-center gap-4 rounded-[10px] border-[1.5px] border-white bg-ink py-2 pr-2 pl-4 text-sm text-white shadow-[0_10px_28px_rgb(20_26_34/0.35)]"
            onMouseEnter={() => setHeld(true)}
            onMouseLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
          >
            <span>{toast.message}</span>
            {toast.link && (
              <Link href={toast.link.href} className="inline-flex min-h-9 shrink-0 items-center rounded-lg border-[1.5px] border-white px-3 font-semibold text-white hover:bg-white/14 max-sm:min-h-11">
                {toast.link.label}
              </Link>
            )}
            {toast.undo && (
              <button
                type="button"
                className="inline-flex min-h-9 items-center rounded-lg border-[1.5px] border-white px-3 font-semibold text-white hover:bg-white/14 max-sm:min-h-11"
                disabled={undoing}
                aria-busy={undoing}
                onClick={() => {
                  setUndoing(true);
                  // A transition, so "Undone." shows together with the page as it is again, not before it.
                  startTransition(async () => {
                    const result = await toast.undo?.();
                    startTransition(() => {
                      setUndoing(false);
                      setToast({ id: next.current++, message: (result && result.error) || "Undone." });
                    });
                  });
                }}
              >
                {undoing ? "Undoing…" : "Undo"}
              </button>
            )}
            <button
              type="button"
              aria-label="Close"
              className="flex size-9 items-center justify-center rounded-lg text-xl text-white hover:bg-white/14 max-sm:size-11"
              onClick={() => setToast(null)}
            >
              ×
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
