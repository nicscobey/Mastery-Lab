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
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        Redeem a teacher invitation
      </h1>
      <p className="mt-2 text-slate-600">
        Enter the code from your invitation. It only works for the email
        address it was sent to.
      </p>
      <Card className="mt-6 p-6">
        <InviteForm />
      </Card>
    </main>
  );
}
