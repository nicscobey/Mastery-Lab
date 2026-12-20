"use client";

import { useEffect } from "react";
import { markResourceOpened } from "@/lib/resource-open-actions";

/** Records that a student opened this resource ("✓ Opened" on the class page, U4). Draws nothing. */
export function MarkOpened({ resourceId }: { resourceId: string }) {
  useEffect(() => {
    void markResourceOpened(resourceId);
  }, [resourceId]);
  return null;
}
