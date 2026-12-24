import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { homeLink } from "@/app/ui/home/panels";
import { NewsChoices } from "@/app/ui/news/news-choices";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";
import { STUDENT_CHOICES, TEACHER_CHOICES } from "@/lib/news";
import { getNewsState } from "@/lib/news-data";

export const metadata: Metadata = { title: "News settings" };

export default function NewsSettingsPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Settings />
      </Suspense>
    </main>
  );
}

async function Settings() {
  const user = await requireUser();
  const { off } = await getNewsState();
  return (
    <SeeAllPage title="News settings" back={{ href: "/profile", label: "Profile" }}>
      <p className="text-sm text-slate-700">Choose what the News list tells you about.</p>
      <NewsChoices choices={user.isTeacher ? TEACHER_CHOICES : STUDENT_CHOICES} off={off} />
      <p className="text-sm text-slate-600">
        {user.isTeacher ? (
          <>
            Work to grade and Needs attention stay on Home either way. For a desktop alert when a student leaves, turn on{" "}
            <Link href="/profile#test-alerts" className={homeLink}>
              test alerts
            </Link>
            .
          </>
        ) : (
          "Your work stays on Home either way. Nothing pops up while you’re in a quiz or test."
        )}
      </p>
    </SeeAllPage>
  );
}
