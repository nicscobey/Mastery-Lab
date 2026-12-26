/** Names on the left, what each is on the right. */
export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="divide-y divide-slate-200">
      {rows.map(([name, value]) => (
        <div key={name} className="flex flex-wrap gap-x-4 gap-y-0.5 px-4 py-2.5">
          <dt className="w-38 shrink-0 font-semibold text-slate-900">{name}</dt>
          <dd className="min-w-0 flex-1 basis-44 wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
