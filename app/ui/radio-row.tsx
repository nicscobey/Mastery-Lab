/** One choice of a few, with a line about what it does. */
export function RadioRow({ name, checked, onChange, title, children, disabled = false }: { name: string; checked: boolean; onChange: () => void; title: string; children?: React.ReactNode; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="radio" name={name} className="mt-0.5" checked={checked} onChange={onChange} disabled={disabled} />
      <span>
        <span className="block font-medium text-slate-900">{title}</span>
        {children && <span className="block text-slate-600">{children}</span>}
      </span>
    </label>
  );
}
