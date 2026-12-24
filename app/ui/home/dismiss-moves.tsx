"use client";

import { DismissButton } from "@/app/ui/home/dismiss";
import { setMovesSeen } from "@/lib/admin-classes-actions";

export function DismissMoves({ ids, name }: { ids: number[]; name: string }) {
  return (
    <DismissButton
      name={name}
      message="Dismissed. The class stays in My Classes."
      action={async () => {
        const { error } = await setMovesSeen(ids, true);
        return error ? { error } : { id: "" };
      }}
      undo={() => setMovesSeen(ids, false)}
    />
  );
}
