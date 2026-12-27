"use client";

import { useTransition } from "@/app/ui/use-transition";
import { useInBrowser } from "@/app/ui/local-time";
import { useToast } from "@/app/ui/toast";
import { putAwayNote } from "@/lib/class-copy-actions";

/** They stay in My Classes, which says the same. */
export function DismissNewClasses({ ids }: { ids: string[] }) {
  const ready = useInBrowser();
  const toast = useToast();
  const [busy, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-plain btn-small"
      disabled={!ready || busy}
      onClick={() =>
        start(async () => {
          const r = await putAwayNote(ids);
          toast({ message: r.error ?? "Dismissed. Your new classes are in My Classes." });
        })
      }
    >
      Dismiss
    </button>
  );
}
