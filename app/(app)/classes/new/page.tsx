import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";

// Classes are made in Admin now (docs/school-years-design.md §4). An old link
// or bookmark opens that page for an admin, and My Classes, which says who to
// ask, for everyone else.
export default function NewClassPage() {
  return (
    <Suspense fallback={null}>
      <Go />
    </Suspense>
  );
}

async function Go(): Promise<React.ReactNode> {
  const user = await requireTeacher();
  redirect(user.isAdmin ? "/admin/classes/new" : "/classes");
}
