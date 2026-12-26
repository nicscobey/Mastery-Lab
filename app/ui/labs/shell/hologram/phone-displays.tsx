/** What the hologram's displays say, over the buttons on a phone, where they're too small to read (or behind a card). */
export function PhoneDisplays({ shown }: { shown: readonly { title: string; value: string | null }[] }) {
  return (
    <dl className="mb-2 grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-slate-50 px-2 py-1 text-center text-xs sm:hidden" data-testid="phone-displays">
      {shown.map((d, i) => (
        <div key={i}>
          <dt className="text-slate-600">{d.title}</dt>
          <dd className="font-semibold text-slate-900">{d.value ?? "off"}</dd>
        </div>
      ))}
    </dl>
  );
}
