import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { MoreMenu } from "@/app/ui/assessment-after";
import { ResourceEditor } from "@/app/ui/resource-editor";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath, studentResourcePath } from "@/lib/paths";
import { duplicateResource, removeResource } from "@/lib/resource-actions";
import { getTeacherResource } from "@/lib/resources-data";

export const metadata: Metadata = {
  title: "Resource",
};

// A resource in its class (docs/resources-design.md §4): one page with the
// editor across it, Show to students, and the items it shows beside.
export default function ResourcePage({ params, searchParams }: PageProps<"/classes/[id]/resources/[resourceId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ResourceSkeleton />}>{Promise.all([params, searchParams]).then(([{ id, resourceId }, query]) => (
          <Resource courseId={id} resourceId={resourceId} isNew={query.new === "1"} />
        ))}</Suspense>
    </main>
  );
}

async function Resource({ courseId, resourceId, isNew }: { courseId: string; resourceId: string; isNew: boolean }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  if (!content) notFound();
  const page = await getTeacherResource(content, resourceId);
  if (!page) notFound();
  const { resource } = page;
  const unit = content.units.find((u) => u.id === resource.unitId);
  const linkedCount = resource.linkedTo.length;

  return (
    <ResourceEditor
      key={resource.resourceId}
      courseId={courseId}
      resourceId={resource.resourceId}
      title={resource.title}
      html={resource.html}
      files={page.files}
      visible={resource.visible}
      linkedTo={resource.linkedTo}
      items={page.items}
      units={content.units.map((u) => ({ id: u.id, title: u.title }))}
      isNew={isNew}
      pinned={resource.pinnedAt !== null}
      previewHref={studentResourcePath(resource.resourceId)}
      breadcrumb={
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
            {content.course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
            {unit?.title ?? "No unit"}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">Resource</span>
        </nav>
      }
      more={
        <MoreMenu>
          <ActionButton action={duplicateResource.bind(null, courseId, resource.resourceId)} label="Duplicate" pendingLabel="Duplicating…" />
          <ActionButton
            action={removeResource.bind(null, courseId, resource.resourceId)}
            label="Remove from class"
            pendingLabel="Removing…"
            tone="danger"
            confirmMessage={`Remove ${resource.title}? Its text is deleted${linkedCount ? ` and it stops showing beside ${linkedCount} ${linkedCount === 1 ? "item" : "items"}` : ""}. This can't be undone.`}
          />
        </MoreMenu>
      }
    />
  );
}

function ResourceSkeleton() {
  return (
    <div className="space-y-4 pt-4" aria-busy="true" aria-label="Loading the resource">
      <div className="h-4 w-1/3 animate-pulse rounded bg-slate-200" />
      <div className="h-8 w-2/3 animate-pulse rounded bg-slate-200" />
      <div className="h-96 w-full animate-pulse rounded-xl bg-slate-200" />
    </div>
  );
}
