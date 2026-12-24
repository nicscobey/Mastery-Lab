import type { Metadata } from "next";
import { Card } from "@/app/ui/card";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { getAdminGrading } from "@/lib/letters-data";

export const metadata: Metadata = {
  title: "Admin: Classes",
};

export default function AdminClassesPage() {
  return (
    <AdminPageFrame tab="classes">
      <Classes />
    </AdminPageFrame>
  );
}

async function Classes() {
  await requireAdmin();
  const { classes } = await getAdminGrading();
  return (
    <Card title={`Classes (${classes.length})`}>
      <ul className="divide-y divide-slate-100 text-sm">
        {classes.map((c) => (
          <li key={c.id} className="px-5 py-3">
            <span className="font-medium text-slate-900">{c.name}</span> · {c.teacher}
          </li>
        ))}
      </ul>
    </Card>
  );
}
