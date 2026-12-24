import type { Metadata } from "next";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { HelpInbox } from "@/app/ui/help/help-inbox";
import { getHelpInbox } from "@/lib/help-data";

export const metadata: Metadata = { title: "Admin: Problems and ideas" };

// Admin › Problems and ideas (docs/help-design.md §5): what people sent with
// Help. Admins only; others go Home, and the database checks again.
export default function ProblemsAndIdeasPage() {
  return (
    <AdminPageFrame tab="help">
      <Inbox />
    </AdminPageFrame>
  );
}

async function Inbox() {
  await requireAdmin();
  return <HelpInbox notes={await getHelpInbox()} />;
}
