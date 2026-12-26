"use client";

import { useEffect } from "react";
import { openPdf, warmPdf } from "@/lib/grader-pdf";

/**
 * Gets the first student's PDF ready while the grader is still loading: the
 * PDF reader right away, the PDF as soon as the server has found it. It goes
 * beside the grader's Suspense, not inside: React keeps a loading state on
 * screen for at least 300 ms, and nothing inside it starts before that.
 */
export function WarmPdf({ first }: { first: Promise<{ versionId: string; url: string } | null> }) {
  useEffect(() => {
    warmPdf();
    let live = true;
    first.then(
      // The grader opens the same one, and says so if it can't be read.
      (pdf) => void (live && pdf && openPdf(pdf.versionId, pdf.url).catch(() => {})),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [first]);
  return null;
}
