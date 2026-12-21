import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SaltyPortraitCapture } from "@/app/ui/labs/shell/salty/portrait-capture";

// Development only: Salty's portrait in one mood, without his goggles, for
// making practice's still pictures (scripts/salty-portraits.mjs). Never in a
// production build.
export default function SaltyCapturePage({ searchParams }: { searchParams: Promise<{ mood?: string; goggles?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <Capture searchParams={searchParams} />
    </Suspense>
  );
}

async function Capture({ searchParams }: { searchParams: Promise<{ mood?: string; goggles?: string }> }) {
  const q = await searchParams;
  return <SaltyPortraitCapture mood={q.mood} goggles={q.goggles === "1"} />;
}
