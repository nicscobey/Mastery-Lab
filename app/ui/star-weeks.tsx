// A student's last 4 weeks of practice, for their teacher (Game mode, GS2):
// practice days and stars each week. Their own numbers only: never compared
// with other students. Stars never change a grade.

const short = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function StarWeeks({
  name,
  weeks,
}: {
  name: string;
  weeks: { weekStart: string; practiceDays: number; stars: number }[] | null;
}) {
  const top = Math.max(1, ...(weeks ?? []).map((w) => w.stars));
  return (
    <section aria-labelledby="star-weeks" className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs" data-testid="star-weeks">
      <header className="px-5 py-3">
        <h2 id="star-weeks" className="text-base font-semibold text-slate-900">
          Practice, last 4 weeks
        </h2>
        <p className="text-sm text-slate-600">Days with practice and stars earned each week. Stars only change grades through extra credit you add in Settings.</p>
      </header>
      {weeks === null ? (
        <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-600">
          This couldn&rsquo;t be loaded. Reload the page to try again.
        </p>
      ) : (
        <table className="w-full border-t border-slate-100 text-left text-sm">
          <caption className="sr-only">{name}&rsquo;s practice days and stars, each of the last 4 weeks</caption>
          <thead className="bg-slate-50 text-xs font-semibold text-slate-500">
            <tr>
              <th scope="col" className="px-5 py-2">Week of</th>
              <th scope="col" className="px-3 py-2">Practice days</th>
              <th scope="col" className="px-5 py-2">Stars</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w, i) => (
              <tr key={w.weekStart} className="border-t border-slate-100" data-testid="star-week">
                <th scope="row" className="px-5 py-2 font-medium text-slate-800">
                  {i === weeks.length - 1 ? "This week" : short.format(new Date(`${w.weekStart}T00:00:00Z`))}
                </th>
                <td className="px-3 py-2 tabular-nums text-slate-700">{w.practiceDays} of 7</td>
                <td className="px-5 py-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-28 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                      <span className="block h-full rounded-full bg-amber-400" style={{ width: `${Math.round((w.stars / top) * 100)}%` }} />
                    </span>
                    <span className="tabular-nums text-slate-800">{w.stars}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
