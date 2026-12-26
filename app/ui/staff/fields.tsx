import { inputClass } from "@/app/ui/form-styles";
import { TIME_ZONES, zoneName } from "@/lib/schools";

/** A word box with its name above and a hint below. */
export function Field({ id, label, hint, ...input }: { id: string; label: string; hint?: string } & Omit<React.ComponentProps<"input">, "id">) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold">
        {label}
      </label>
      <input id={id} autoComplete="off" aria-describedby={hint ? `${id}-hint` : undefined} className={inputClass} {...input} />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-slate-600">
          {hint}
        </p>
      )}
    </div>
  );
}

export function ZoneField({ id, value, onChange }: { id: string; value: string; onChange: (zone: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold">
        Time zone
      </label>
      <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        {!TIME_ZONES.some(([z]) => z === value) && <option value={value}>{zoneName(value)}</option>}
        {TIME_ZONES.map(([z, name]) => (
          <option key={z} value={z}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Problem({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="font-semibold text-red-800">
      {children}
    </p>
  ) : null;
}
