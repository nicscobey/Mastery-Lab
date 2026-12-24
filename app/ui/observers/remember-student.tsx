"use client";

import { useEffect } from "react";
import { LAST_STUDENT } from "@/lib/observers";

/** Home opens on the student looked at last, on this device. */
export function RememberStudent({ id }: { id: string }) {
  useEffect(() => {
    document.cookie = `${LAST_STUDENT}=${id}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [id]);
  return null;
}
