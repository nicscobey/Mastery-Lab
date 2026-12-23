/**
 * A panel: white with a navy border and, with a title, a navy title bar.
 * Contents are clipped to the rounded corners, so full-width rows' hover
 * backgrounds stay inside them. A button in `action` turns white by itself.
 */
export function Card({
  title,
  count,
  description,
  action,
  children,
  className = "",
}: {
  title?: string;
  /** A small count beside the title. */
  count?: React.ReactNode;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel overflow-hidden ${className}`}>
      {title && (
        <header className="bar flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
              {count}
            </div>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
