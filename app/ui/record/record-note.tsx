"use client";

import { PostedAt } from "@/app/ui/home/times";
import type { StudentRecord } from "@/lib/student-record";

/** Where the records are from, and how fresh they are. Made-up ones say so. */
export function RecordFrom({ r }: { r: Pick<StudentRecord, "source" | "updatedAt" | "failed"> }) {
  if (r.source === "made_up") return <>These are made-up records, for testing.</>;
  if (r.failed) return <>STEMwise couldn’t reach Blackbaud the last time it tried. It keeps trying, so nothing is needed from you.</>;
  return (
    <>
      From Blackbaud, updated <PostedAt at={r.updatedAt} />.
    </>
  );
}
