"use client";

import Link from "next/link";
import { useState } from "react";
import { InviteTeacherForm, WaitingInvites } from "@/app/ui/admin-teachers";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { PopUp } from "@/app/ui/pop-up";
import type { AdminInvite } from "@/lib/admin";
import { inviteObserverPath } from "@/lib/paths";

/** "+ Invite", at the top of People. */
export function InviteButton() {
  const [open, setOpen] = useState(false);
  const ready = useInBrowser();
  return (
    <>
      <button type="button" className={primaryButtonClass} disabled={!ready} onClick={() => setOpen(true)}>
        + Invite
      </button>
      {open && (
        <PopUp title="Invite someone" size="question" onClose={() => setOpen(false)}>
          <InviteTeacherForm />
          <div className="mt-4 space-y-2 border-t border-itemline pt-4 text-sm">
            <p className="font-semibold">A parent, guardian or tutor</p>
            <Link href={inviteObserverPath()} className="btn btn-plain">
              Invite an observer
            </Link>
            <p className="text-slate-700">Students don’t need an invitation. A student makes an account and types a class code.</p>
          </div>
        </PopUp>
      )}
    </>
  );
}

/** "2 invitations are waiting", with the list behind a button. */
export function InvitesLine({ invites }: { invites: AdminInvite[] }) {
  const [open, setOpen] = useState(false);
  const ready = useInBrowser();
  if (invites.length === 0 && !open) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-itemline bg-gray px-4 py-2.5 text-sm" data-testid="invites-line">
      <p className="min-w-0 flex-1 basis-56">
        <strong>
          {invites.length === 1 ? "1 invitation is" : `${invites.length} invitations are`} waiting.
        </strong>{" "}
        {invites.length > 0 && (
          <>
            {invites.length === 1 ? "It" : "The oldest"} stops working <LocalTime value={invites[0].expiresAt} weekday />.
          </>
        )}
      </p>
      <button type="button" className={smallSecondaryButtonClass} disabled={!ready} onClick={() => setOpen(true)}>
        See invitations
      </button>
      {open && (
        <PopUp title="Invitations waiting" size="form" onClose={() => setOpen(false)}>
          <WaitingInvites invites={invites} />
        </PopUp>
      )}
    </div>
  );
}
