"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { CourseImportError } from "@/lib/canvas-course/limits";
import { holdExport } from "@/lib/canvas-course/held-export";
import { slimCourseExport } from "@/lib/canvas-course/slim";
import { courseImportUploaded, startCourseImport } from "@/lib/course-import-actions";
import { createClient } from "@/lib/supabase/client";

// Step 1: the course export. The browser picks out the questions and settings
// and uploads only those, straight to private storage.

type Working = "preparing" | "uploading" | null;

export function CourseImportUpload({
  courseId,
  className,
  problem,
  again = false,
}: {
  courseId: string;
  className: string;
  /** Why the last file couldn't be read. */
  problem: string | null;
  /** After an import: only a button until it's asked for. */
  again?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const ready = useInBrowser();
  const [open, setOpen] = useState(!again);
  const [working, setWorking] = useState<Working>(null);
  const [error, setError] = useState<string | null>(problem);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  // A file dropped beside the box would otherwise make the browser open it.
  useEffect(() => {
    if (!open) return;
    const block = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, [open]);

  // Leaving now would stop the upload.
  useEffect(() => {
    if (!working) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working]);

  async function take(files: File[]) {
    if (working || files.length === 0) return;
    if (files.length > 1) return setError("Choose one file at a time.");
    setError(null);
    setWorking("preparing");
    try {
      const small = await slimCourseExport(files[0]);
      setWorking("uploading");
      const started = await startCourseImport(courseId, files[0].name);
      if ("error" in started) throw new CourseImportError(started.error);
      // The review step takes the questions' pictures from it (P2).
      holdExport(started.importId, files[0]);
      const sent = await createClient()
        .storage.from("course-imports")
        .uploadToSignedUrl(started.path, started.token, small, { contentType: "application/zip" });
      if (sent.error) throw new CourseImportError("The upload didn't finish. Check your connection and choose the file again.");
      const ok = await courseImportUploaded(courseId, started.importId);
      if ("error" in ok) throw new CourseImportError(ok.error);
      // The job starts now; the next screen asks again if this doesn't arrive.
      void fetch(`/api/course-imports/${started.importId}`, { method: "POST", keepalive: true }).catch(() => {});
      router.refresh();
    } catch (e) {
      setError(
        e instanceof CourseImportError ? e.message : "That file couldn't be opened. Check your connection, then choose the file again.",
      );
    }
    setWorking(null);
  }

  if (!open) {
    return (
      <button type="button" className={secondaryButtonClass} onClick={() => setOpen(true)}>
        Import from Canvas again
      </button>
    );
  }
  return (
    <Card title="Get your course from Canvas">
      <div className="space-y-5 px-5 py-5 text-sm text-slate-700">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            In Canvas, open the course and choose <strong>Settings</strong> at the bottom of its menu.
          </li>
          <li>
            On the right, choose <strong>Export Course Content</strong>.
          </li>
          <li>
            Choose <strong>Course</strong>, then <strong>Create Export</strong>. Canvas can take a few minutes.
          </li>
          <li>
            Choose <strong>New Export</strong> to download it. The file&rsquo;s name ends in <strong>.imscc</strong>. Don&rsquo;t unzip it.
          </li>
        </ol>

        <div
          onDragEnter={(e) => {
            e.preventDefault();
            depth.current += 1;
            setDragging(true);
          }}
          onDragLeave={() => {
            depth.current = Math.max(0, depth.current - 1);
            if (depth.current === 0) setDragging(false);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            depth.current = 0;
            setDragging(false);
            void take(Array.from(e.dataTransfer.files));
          }}
          className={`rounded-xl border-2 border-dashed px-5 py-8 text-center ${dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-slate-50"}`}
        >
          {working ? (
            <p role="status" className="font-medium text-slate-900">
              {working === "preparing" ? "Opening your file…" : "Uploading… Keep this page open."}
            </p>
          ) : (
            <>
              <p className="mb-3">Drop the .imscc file here, or</p>
              {/* The input is focusable, so it works by keyboard; the label is its button. */}
              <input
                id={id}
                type="file"
                accept=".imscc,.zip,application/zip"
                disabled={!ready}
                className="peer sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void take(files);
                }}
              />
              <label
                htmlFor={id}
                className={`${primaryButtonClass} cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600 ${ready ? "" : "pointer-events-none opacity-60"}`}
              >
                Choose the file
              </label>
            </>
          )}
        </div>
        {error && !working && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-800">
            {error}
          </p>
        )}
        <p className="text-slate-600">
          You&rsquo;ll see everything before it goes into {className}, and students see none of it until you assign it. Pictures, videos and
          documents stay on your computer: STEMwise can&rsquo;t bring those over yet. No grades or student work are in the file.
        </p>
      </div>
    </Card>
  );
}
