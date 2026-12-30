"use client";

import dynamic from "next/dynamic";
import type { LabAccess } from "@/lib/labs/access";
import type { BoneList } from "@/lib/labs/dissection/bones";

// The dissection table runs in the browser only (WebGL); it isn't server-rendered.
const DissectionLab = dynamic(() => import("./dissection-lab"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-900 text-sm text-slate-300">
      Loading the 3D lab…
    </div>
  ),
});

/** `labId`: one lab for each region (lib/labs/dissection/labs.ts). `list`: the class's bone list. */
export function DissectionLoader({ labId, title, access, list }: { labId: string; title: string; access: LabAccess; list: BoneList | null }) {
  return <DissectionLab labId={labId} title={title} access={access} list={list} />;
}
