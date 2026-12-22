/** On an item's page, for a student their teacher excused from it (docs/letter-grades-semesters-design.md). */
export function ExcusedNote({ what, still, className = "" }: { what: string; /** What they can still do. */ still?: string; className?: string }) {
  return (
    <p className={`rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 ${className}`} role="status" data-testid="excused-note">
      <span className="font-semibold">Excused.</span> Your teacher excused you from this {what}: it won&rsquo;t count toward your grade.
      {still && ` ${still}`}
    </p>
  );
}

/** For work a student can't hand in any more, because its semester is closed (step 6). */
export function LateClosedNote({ what, className = "" }: { what: string; className?: string }) {
  return (
    <p className={`rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-800 ${className}`} role="status" data-testid="late-closed">
      <span className="font-semibold">The semester this counted in is closed.</span> You can&rsquo;t {what} any more. Talk to your teacher if you think that&rsquo;s a mistake.
    </p>
  );
}
