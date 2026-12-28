"use client";

import dynamic from "next/dynamic";
import type { LabAccess } from "@/lib/labs/access";

// The dissection table runs in the browser only (WebGL); it isn't server-rendered.
const DissectionLab = dynamic(() => import("./dissection-lab"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-900 text-sm text-slate-300">
      Loading the 3D lab…
    </div>
  ),
});

/** `labId`: one lab for each region (lib/labs/dissection/labs.ts). */
export function DissectionLoader({ labId, title, access }: { labId: string; title: string; access: LabAccess }) {
  return <DissectionLab labId={labId} title={title} access={access} />;
}
