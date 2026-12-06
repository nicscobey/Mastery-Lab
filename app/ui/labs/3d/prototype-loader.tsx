"use client";

import dynamic from "next/dynamic";
import type { LabAccess } from "@/lib/labs/access";

// The 3D prototype runs in the browser only (WebGL); it isn't server-rendered.
const TitrationPrototype = dynamic(() => import("./prototype"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-900 text-sm text-slate-300">
      Loading the 3D lab…
    </div>
  ),
});

export function PrototypeLoader({ access }: { access: LabAccess }) {
  return <TitrationPrototype access={access} />;
}
