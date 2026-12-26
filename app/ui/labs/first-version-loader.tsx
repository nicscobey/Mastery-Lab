"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { FirstVersionId } from "@/lib/labs/first-versions";
import { labPageHref, type LabMode } from "@/lib/labs/registry";

// The labs that are first versions (lib/labs/first-versions.ts): a teacher's
// Preview only, so nothing is saved (`keep` is left out). Each is fetched when
// it's opened, and runs in the browser only (WebGL).

type Lab = ComponentType<{ onlyMode?: LabMode | null; backHref?: string }>;

const options = {
  ssr: false,
  loading: () => (
    <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-900 text-sm text-slate-300">
      Loading the 3D lab…
    </div>
  ),
};

const LABS: Record<FirstVersionId, Lab> = {
  "atomic-structure": dynamic(() => import("./atomic-structure/atom-lab"), options),
  "molecular-polarity": dynamic(() => import("./molecules/molecule-lab"), options),
  "mole-conversions": dynamic(() => import("./mole-conversions/mole-lab"), options),
  "balancing-equations": dynamic(() => import("./balancing/balancing-lab"), options),
  "ionic-equations": dynamic(() => import("./ions/ionic-equations-lab"), options),
  "activity-series": dynamic(() => import("./metals/activity-series-lab"), options),
  stoichiometry: dynamic(() => import("./stoichiometry/stoich-lab"), options),
  "gas-laws": dynamic(() => import("./gas/gas-laws-lab"), options),
};

export function FirstVersionLoader({ id, mode }: { id: FirstVersionId; mode: LabMode | null }) {
  const Lab = LABS[id];
  return <Lab onlyMode={mode} backHref={labPageHref(id)} />;
}
