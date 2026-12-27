"use client";

import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";
import { updateDisplayName } from "@/lib/auth-actions";

export function ProfileForm({ displayName, isTeacher }: { displayName: string; isTeacher: boolean }) {
  const id = useId();
  const [state, action, pending] = useActionState(updateDisplayName, undefined);
  // Controlled, so a server-side error doesn't wipe what was typed.
  const [name, setName] = useState(displayName);

  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor={`${id}-name`} className="block text-sm font-medium text-slate-700">
          Your name
        </label>
        <p className="mt-0.5 text-sm text-slate-500">
          {isTeacher
            ? "Students see this name on their classes."
            : "Your teachers see this name on class lists and grades. Use your real name."}
        </p>
        <input
          id={`${id}-name`}
          name="displayName"
          type="text"
          required
          maxLength={80}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={`${inputClass} max-w-md`}
        />
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state?.saved && (
        <p role="status" className="text-sm text-accent-700">
          Saved.
        </p>
      )}
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
