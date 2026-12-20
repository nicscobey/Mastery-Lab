import { storageText } from "@/lib/content-files";

// The teacher's storage (docs/resources-design.md §3, R2): files and pictures
// across all their classes, against their 10 GB.
export function StorageMeter({ storage }: { storage: { used: number; limit: number } | null }) {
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
    </section>
  );
}
