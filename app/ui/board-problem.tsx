/**
 * What went wrong with a change made in a long list (Units, Materials). It
 * stays in view however far down the list the change was made.
 */
export function BoardProblem({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="sticky top-2 z-30 flex items-start gap-3 rounded-lg bg-red-50 py-2 pr-2 pl-3 text-sm text-red-700 ring-1 ring-red-200">
      <p role="alert" className="min-w-0 flex-1 py-1.5">
        {children}
      </p>
      <button type="button" aria-label="Close this message" onClick={onClose} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-xl hover:bg-red-100 max-sm:size-11">
        ×
      </button>
    </div>
  );
}
