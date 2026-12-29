"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { BoneListUse } from "@/app/ui/bone-list-picker";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { reach } from "@/app/ui/reach";
import { boneListUse, saveBoneList } from "@/lib/bone-list-actions";
import { listSays, type BoneList } from "@/lib/labs/dissection/bones";

// The class's bone list, at the top of a unit with a bone lab in it. The
// picker has every bone's name, so it's only loaded once it's opened.
const ChangeBoneList = dynamic(() => import("@/app/ui/bone-list-picker").then((m) => m.ChangeBoneList), { ssr: false });

export type ClassBones = { list: BoneList; /** "45 bones and 56 parts". */ size: string; /** Changes the class's settings. */ canChange: boolean };

export function BoneListLine({ courseId, bones }: { courseId: string; bones: ClassBones }) {
  const [open, setOpen] = useState(false);
  const [use, setUse] = useState<BoneListUse | null>();
  const [saved, setSaved] = useState(false);
  const change = () => {
    setSaved(false);
    setUse(undefined);
    setOpen(true);
    // Not reached: the pop-up then says it in general.
    boneListUse(courseId).then(setUse, () => setUse(null));
  };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-slate-50 px-5 py-2" data-testid="bone-list-line">
      <p className="min-w-0 flex-1 text-sm text-slate-900">
        <b className="text-navy">Bone list:</b> {listSays(bones.list)} <span className="text-slate-600">({bones.size})</span>
      </p>
      <span role="status" className="text-sm text-accent-700">
        {saved && "✓ Saved"}
      </span>
      {bones.canChange && (
        <button type="button" className={smallSecondaryButtonClass} onClick={change} aria-label="Change the bone list">
          Change
        </button>
      )}
      {open && (
        <ChangeBoneList
          list={bones.list}
          use={use}
          onClose={() => setOpen(false)}
          onSave={async (list) => {
            const r = await reach(saveBoneList(courseId, list));
            setSaved(!r.error);
            return r.error ?? null;
          }}
        />
      )}
    </div>
  );
}
