import { storageText } from "@/lib/content-files";
import { cleanupText, type CleanupDay } from "@/lib/file-cleanup";

// The teacher's storage (docs/resources-design.md §3, R2): files and pictures
// across all their classes, against their 10 GB. Below it, what the daily
// cleanup removed lately (docs/review/picture-cleanup.md).
export function StorageMeter({
  storage,
  cleanups = [],
}: {
  storage: { used: number; limit: number } | null;
  /** The last days unused pictures and files were removed, newest first; null if they couldn't be read. */
  cleanups?: CleanupDay[] | null;
}) {
  return (
    <section aria-labelledby="storage-h" className="rounded-lg border border-slate-200 bg-white p-4" data-testid="storage-meter">
      <h2 id="storage-h" className="text-sm font-semibold text-slate-900">
        Storage
      </h2>
      {storage ? (
        <>
          <p className="mt-1 text-sm text-slate-700" data-testid="storage-used">
            {storageText(storage.used, storage.limit)}
          </p>
          <meter
            className="mt-2 h-2 w-full"
            min={0}
            max={storage.limit}
            value={storage.used}
            high={storage.limit * 0.9}
            aria-label="Storage used"
          />
          <p className="mt-1 text-xs text-slate-500">Pictures and files you add to questions and instructions, in all your classes.</p>
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-600">Your storage couldn&rsquo;t be read just now. Reload the page to see it.</p>
      )}
      <div className="mt-3 border-t border-slate-100 pt-3" data-testid="storage-cleanups">
        <p className="text-xs text-slate-500">
          Pictures and files that nothing uses (added but never saved, or from an import you cancelled) are removed after 2 days.
        </p>
        {cleanups === null ? (
          <p className="mt-1 text-sm text-slate-600">What was removed couldn&rsquo;t be read just now. Reload the page to see it.</p>
        ) : cleanups.length > 0 ? (
          <ul className="mt-1 space-y-0.5 text-sm text-slate-700" aria-label="Unused pictures and files removed">
            {cleanups.map((d) => (
              <li key={d.day} data-testid="storage-cleanup">
                {cleanupText(d)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
