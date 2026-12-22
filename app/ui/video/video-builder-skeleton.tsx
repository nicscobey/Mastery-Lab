import { PageTopSkeleton } from "@/app/ui/page-top";
// While the teacher's video page loads: its shape (breadcrumb, title, the
// four tabs, the player and the side panel), so nothing jumps when it arrives.
export function VideoBuilderSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the video" data-testid="video-page-skeleton">
      <PageTopSkeleton tabs />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-3">
          <div className="aspect-video animate-pulse rounded-xl bg-slate-200" />
          <div className="h-8 rounded-lg bg-slate-100" />
          <div className="h-24 rounded-lg border border-slate-200 bg-white" />
        </div>
        <div className="h-64 rounded-lg border border-slate-200 bg-white" />
      </div>
    </div>
  );
}
