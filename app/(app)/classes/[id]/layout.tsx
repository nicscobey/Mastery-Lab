import { ClassRole } from "@/app/ui/class-role";
import { ClosedClass, type ClosedInfo } from "@/app/ui/closed-class";
import { getCurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// Around every page of a class: what the teacher may change there, for the
// buttons inside (docs/co-teachers-design.md §4), and whether the class is
// closed (docs/school-years-design.md §7). Neither is waited for here, so each
// page still shows its own loading state.
export default function ClassLayout({ children, params }: LayoutProps<"/classes/[id]">) {
  const closed = params.then(({ id }) => closedInfo(id));
  return (
    <ClassRole rights={Promise.all([params, closed]).then(([{ id }, c]) => rightsIn(id, c !== null))}>
      <ClosedClass info={closed}>{children}</ClosedClass>
    </ClassRole>
  );
}

/** Nobody changes anything in a closed class. */
async function rightsIn(courseId: string, closed: boolean) {
  if (closed) return { canEdit: false, canChangeSettings: false };
  const user = await getCurrentUser();
  const access = user?.isTeacher ? await getClassAccess(courseId).catch(() => null) : null;
  return { canEdit: access?.canEdit ?? true, canChangeSettings: access?.canChangeSettings ?? true };
}

/** For its teachers; a student's pages say it themselves. */
async function closedInfo(id: string): Promise<ClosedInfo> {
  if (!isUuid(id)) return null;
  const user = await getCurrentUser();
  if (!user?.isTeacher || !(await getClassAccess(id).catch(() => null))) return null;
  const { data } = await (await createClient()).from("courses").select("id, name, closed_at").eq("id", id).not("closed_at", "is", null).maybeSingle();
  return data && { id: data.id as string, name: data.name as string, closedAt: data.closed_at as string };
}
