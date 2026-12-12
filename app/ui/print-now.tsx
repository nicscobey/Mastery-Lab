"use client";

import { primaryButtonClass } from "@/app/ui/form-styles";

/** The print page's button: the browser's print dialog, where "Save as PDF" makes the file. */
export function PrintNow({ label }: { label: string }) {
  return (
    <button type="button" className={primaryButtonClass} onClick={() => window.print()} data-testid="print-now">
      {label}
    </button>
  );
}
