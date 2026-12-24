"use client";

import { useEffect, useState } from "react";

/** A button that copies `text` and says so for a moment. `text` may be worked out when it's pressed. */
export function CopyButton({ text, label, className = "btn btn-small btn-plain", testId }: { text: string | (() => string); label: string; className?: string; testId?: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const t = setTimeout(() => setStatus("idle"), status === "copied" ? 2000 : 6000);
    return () => clearTimeout(t);
  }, [status]);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className={className}
        data-testid={testId}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(typeof text === "string" ? text : text());
            setStatus("copied");
          } catch {
            setStatus("failed");
          }
        }}
      >
        {status === "copied" ? "Copied" : label}
      </button>
      <span role="status" className={status === "failed" ? "text-sm text-red-800" : "sr-only"}>
        {status === "copied" ? "Copied" : status === "failed" ? "Couldn’t copy. Select the text and copy it instead." : ""}
      </span>
    </span>
  );
}
