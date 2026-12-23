/** On an item's page, for a student their teacher excused from it (docs/letter-grades-semesters-design.md). */
export function ExcusedNote({ what, still, className = "" }: { what: string; /** What they can still do. */ still?: string; className?: string }) {
  return (
    <p className={`rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 ${className}`} role="status" data-testid="excused-note">
      <span className="font-semibold">Excused.</span> Your teacher excused you from this {what}: it won&rsquo;t count toward your grade.
      {still && ` ${still}`}
    </p>
  );
}
