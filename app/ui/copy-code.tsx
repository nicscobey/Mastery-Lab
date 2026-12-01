"use client";

import { useEffect, useState } from "react";

// A code (e.g. a class join code) that copies itself to the clipboard when
// clicked. The code's own element keeps `testId`, so its text is the code alone.
export function CopyCode({
  code,
  className,
  testId,
  muted = false,
}: {
  code: string;
  className?: string;
  testId?: string;
  muted?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status === "idle") return;
    const t = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(t);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={copy}
        title="Click to copy"
        aria-label={`Copy code ${code}`}
        className={`block w-full cursor-pointer rounded-lg bg-slate-50 py-3 text-center transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500 ${className ?? ""}`}
      >
        <span
          data-testid={testId}
          className={`font-mono text-2xl font-semibold tracking-[0.25em] ${muted ? "text-slate-400 line-through" : "text-slate-900"}`}
        >
          {code}
        </span>
      </button>
      <p className="mt-1 h-4 text-center text-xs text-slate-500" aria-live="polite">
        {status === "copied" ? "Copied to clipboard" : status === "failed" ? "Couldn't copy. Select the code instead." : "Click to copy"}
      </p>
    </div>
  );
}
