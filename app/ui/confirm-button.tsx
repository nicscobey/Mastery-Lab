"use client";

import { useFormStatus } from "react-dom";
import { confirmSubmit } from "@/app/ui/confirm";

/** Submit button that asks first, in our own pop-up; `children` names the action there too. */
export function ConfirmButton({
  confirmMessage,
  pendingLabel,
  children,
  className = "",
}: {
  confirmMessage: string;
  pendingLabel: string;
  children: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending} aria-busy={pending}
      aria-busy={pending}
      className={className}
      onClick={confirmSubmit({ message: confirmMessage, action: children })}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

/** Submit button that shows a pending label while its form submits. */
export function SubmitButton({
  pendingLabel,
  children,
  className = "",
}: {
  pendingLabel: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={className}>
      {pending ? pendingLabel : children}
    </button>
  );
}
