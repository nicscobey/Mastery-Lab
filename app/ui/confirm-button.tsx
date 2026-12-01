"use client";

import { useFormStatus } from "react-dom";

/** Submit button that asks for confirmation before its form submits. */
export function ConfirmButton({
  confirmMessage,
  pendingLabel,
  children,
  className = "",
}: {
  confirmMessage: string;
  pendingLabel: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={className}
      onClick={(event) => {
        if (!window.confirm(confirmMessage)) event.preventDefault();
      }}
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
    <button type="submit" disabled={pending} className={className}>
      {pending ? pendingLabel : children}
    </button>
  );
}
