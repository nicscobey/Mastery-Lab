"use client";

/** Prints the page you're on; the browser's print window can also save it as a PDF. */
export function PrintPage() {
  return (
    <button type="button" className="btn btn-small btn-plain shrink-0 print:hidden" onClick={() => window.print()} data-testid="print-page">
      <span>
        Print<span className="max-sm:hidden"> or save as PDF</span>
      </span>
    </button>
  );
}
