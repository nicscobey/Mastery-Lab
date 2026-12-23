/**
 * The top of every page: medium blue from the menu to the right edge, with
 * the page's name, a line of details, its main button and its tabs
 * (docs/ux-principles.md §11). Words and buttons inside turn white by
 * themselves (app/look.css). Put it first inside the page's <main>, which has
 * no padding above it.
 */
export function PageTop({ children, tabs = false, className = "" }: { children: React.ReactNode; tabs?: boolean; className?: string }) {
  return (
    <header className={`page-top mb-5 pt-4 sideways:mb-3 sideways:pt-2 ${tabs ? "" : "pb-4 sideways:pb-2"} ${className}`} data-testid="page-top">
      {children}
    </header>
  );
}

/** The page's name. */
export const pageTitleClass = "page-title";

/** "← My Classes": the way back, above the page's name. */
export const backLinkClass = "inline-flex min-h-8 items-center gap-1.5 text-sm font-medium text-slate-600 underline-offset-4 hover:underline";

/** The top while its page loads: the same blue, so nothing flashes. */
export function PageTopSkeleton({ tabs = false }: { tabs?: boolean }) {
  return (
    <div className={`page-top mb-5 pt-4 ${tabs ? "" : "pb-4"}`} aria-hidden="true">
      <div className="h-8 w-64 max-w-full rounded" style={{ background: "rgb(255 255 255 / 0.25)" }} />
      <div className="mt-3 h-4 w-80 max-w-full rounded" style={{ background: "rgb(255 255 255 / 0.18)" }} />
      {tabs && <div className="mt-4 h-11" />}
    </div>
  );
}

/** A whole page while it loads: the top, then one empty panel. */
export function PageSkeleton({ label = "Loading", tabs = false }: { label?: string; tabs?: boolean }) {
  return (
    <div aria-busy="true" aria-label={label}>
      <PageTopSkeleton tabs={tabs} />
      <div className="panel h-64" />
    </div>
  );
}
