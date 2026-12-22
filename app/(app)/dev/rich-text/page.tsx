import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RichTextPlayground } from "@/app/ui/rich-text-playground";
import { requireTeacher } from "@/lib/auth";
import { testFeaturesAllowed } from "@/lib/test-build";

export const metadata: Metadata = {
  title: "Rich text (test page)",
};

// A test-only page for the shared rich-text editor and the save status
// (builder step 1): it exists only when STEMWISE_DEV_PAGES=1 (the browser
// tests' server sets it) and never in production (only in the tests' own
// local build, lib/test-build.ts). The real screens that use
// these come with the builder pages (step 3).
export default function RichTextDevPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense>
        <Gate />
      </Suspense>
    </main>
  );
}

async function Gate() {
  if (!testFeaturesAllowed() || process.env.STEMWISE_DEV_PAGES !== "1") notFound();
  await requireTeacher();
  return <RichTextPlayground />;
}
