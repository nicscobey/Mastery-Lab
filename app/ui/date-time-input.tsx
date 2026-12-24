"use client";

import { inputClass } from "@/app/ui/form-styles";
import { isoToLocalInput, localInputToIso } from "@/app/ui/local-time";

// A date and time field, in the browser's own zone, with a button to clear it.

export function DateTimeInput({
  label,
  value,
  onChange,
  disabled = false,
  placeholder,
  testId,
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null) => void;
  disabled?: boolean;
  placeholder?: string;
  testId?: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-1">
        <input
          type="datetime-local"
          aria-label={label}
          value={isoToLocalInput(value)}
          disabled={disabled}
          data-testid={testId}
          onChange={(e) => onChange(e.target.value ? localInputToIso(e.target.value) : null)}
          className={`${inputClass} mt-0 w-auto min-w-0 disabled:bg-slate-50 disabled:text-slate-500`}
        />
        {value && !disabled && (
          <button type="button" aria-label={`Clear ${label}`} className="rounded px-1 text-slate-400 hover:text-slate-700" onClick={() => onChange(null)}>
            ×
          </button>
        )}
      </div>
      {!value && placeholder && <span className="mt-1 block text-xs text-slate-600">{placeholder}</span>}
    </div>
  );
}
