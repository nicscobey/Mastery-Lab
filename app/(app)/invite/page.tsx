import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Card } from "@/app/ui/card";
import { InviteForm } from "@/app/ui/invite-form";

export const metadata: Metadata = {
  title: "Redeem teacher invitation",
};

// The page itself is static; redeemInvite() checks the session, and the
// database checks the code, its email binding and the rate limit.
export default function InvitePage() {
  return (
    <main className="mx-auto max-w-xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop>
        <h1 className="page-title">
          Redeem a teacher invitation
        </h1>
        <p className="mt-2 text-slate-600">
          Enter the code from your invitation. It only works for the email
          address it was sent to.
        </p>
      </PageTop>
      <Card className="mt-6 p-6">
        <InviteForm />
      </Card>
    </main>
  );
}
