"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type { ComponentType } from "react";
import type { FirstVersionId } from "@/lib/labs/first-versions";
import { labPageHref, type LabMode } from "@/lib/labs/registry";

// The labs that are first versions (lib/labs/first-versions.ts): a teacher's
// Preview only, so nothing is saved (`keep` is left out). Each is fetched when
// it's opened, and runs in the browser only (WebGL).

type Lab = ComponentType<{ onlyMode?: LabMode | null; backHref?: string; onLeave?: () => void }>;

const Loading = () => (
  <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-900 text-sm text-slate-300">
    Loading the 3D lab…
  </div>
);

// Next reads these options as it builds, so they're written out each time.
const LABS: Record<FirstVersionId, Lab> = {
  "atomic-structure": dynamic(() => import("./atomic-structure/atom-lab"), { ssr: false, loading: Loading }),
  "molecular-polarity": dynamic(() => import("./molecules/molecule-lab"), { ssr: false, loading: Loading }),
  "mole-conversions": dynamic(() => import("./mole-conversions/mole-lab"), { ssr: false, loading: Loading }),
  "balancing-equations": dynamic(() => import("./balancing/balancing-lab"), { ssr: false, loading: Loading }),
  "ionic-equations": dynamic(() => import("./ions/ionic-equations-lab"), { ssr: false, loading: Loading }),
  "activity-series": dynamic(() => import("./metals/activity-series-lab"), { ssr: false, loading: Loading }),
  stoichiometry: dynamic(() => import("./stoichiometry/stoich-lab"), { ssr: false, loading: Loading }),
  "gas-laws": dynamic(() => import("./gas/gas-laws-lab"), { ssr: false, loading: Loading }),
  redox: dynamic(() => import("./redox/redox-lab"), { ssr: false, loading: Loading }),
};

export function FirstVersionLoader({ id, mode }: { id: FirstVersionId; mode: LabMode | null }) {
  const Lab = LABS[id];
  const router = useRouter();
  return <Lab onlyMode={mode} backHref={labPageHref(id)} onLeave={() => router.push(labPageHref(id))} />;
}
