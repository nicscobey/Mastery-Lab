"use client";

import { createContext, use } from "react";

// What the signed-in teacher may change in the class they're looking at
// (docs/co-teachers-design.md §4), for the buttons deep inside its pages. A
// helper sees and grades, so everything else to change is left out. Outside a
// class's pages everything shows; the database decides in any case.

export type ClassRights = { canEdit: boolean; canChangeSettings: boolean };

const ALL: ClassRights = { canEdit: true, canChangeSettings: true };
const RightsContext = createContext<Promise<ClassRights> | null>(null);

/** Around a class's pages. The pages wait for the same answer, so nothing waits twice. */
export function ClassRole({ rights, children }: { rights: Promise<ClassRights>; children: React.ReactNode }) {
  return <RightsContext value={rights}>{children}</RightsContext>;
}

export function useClassRole(): ClassRights {
  const rights = use(RightsContext);
  return rights ? use(rights) : ALL;
}

/** Left out for a helper; with `settings`, also for a co-teacher of only some periods. */
export function EditorsOnly({ settings = false, children }: { settings?: boolean; children: React.ReactNode }) {
  const role = useClassRole();
  return (settings ? role.canChangeSettings : role.canEdit) ? children : null;
}
