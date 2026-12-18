"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "@/app/ui/card";
import { ProgressBar } from "@/app/ui/progress-bar";
import { classUnitsPath } from "@/lib/paths";

// While the background job works. It carries on if the teacher leaves; if a
// job was cut off, this page asks for another, which picks up where it was.

type Progress = { status: string; total: number; done: number; idle: boolean };

export function CourseImportProgress({ courseId, importId, status }: { courseId: string; importId: string; status: "reading" | "importing" }) {
  const router = useRouter();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let quiet = 0;
    const look = async () => {
      let wait = 1_000;
      try {
        const answer = await fetch(`/api/course-imports/${importId}`, { cache: "no-store" });
        if (!answer.ok) throw new Error();
        const now = (await answer.json()) as Progress;
        if (stopped) return;
        setOffline(false);
        setProgress(now);
        if (now.status !== status) {
          router.refresh();
          wait = 3_000;
        } else if (now.idle) {
          // The first look can come before the job has started.
          quiet += 1;
          if (quiet % 5 === 2) await fetch(`/api/course-imports/${importId}`, { method: "POST" });
        } else quiet = 0;
      } catch {
        if (stopped) return;
        setOffline(true);
        wait = 4_000;
      }
      if (!stopped) timer = setTimeout(look, wait);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [importId, status, router]);

  const total = progress?.total ?? 0;
  const done = Math.min(progress?.done ?? 0, total);
  const importing = status === "importing";
  return (
    <Card>
      <div className="space-y-4 px-5 py-8">
        <p role="status" className="text-base font-semibold text-slate-900">
          {importing ? "Importing your course…" : "Reading your course…"}
        </p>
        {importing && (
          <>
            <ProgressBar value={total ? Math.round((done / total) * 100) : 0} label="Import progress" />
            <p className="text-sm text-slate-600">{total ? `${done} of ${total} done` : "Getting started…"}</p>
          </>
        )}
        {offline ? (
          <p className="text-sm text-amber-800">Can&rsquo;t reach STEMwise right now. Trying again…</p>
        ) : (
          <p className="text-sm text-slate-600">
            {importing ? (
              <>
                You can leave this page. Come back to it for the report, or{" "}
                <Link href={classUnitsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                  go to Units
                </Link>
                .
              </>
            ) : (
              "This usually takes a few seconds."
            )}
          </p>
        )}
      </div>
    </Card>
  );
}
