import { ClassRole } from "@/app/ui/class-role";
import { getCurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";

// Around every page of a class: what the teacher may change there, for the
// buttons inside (docs/co-teachers-design.md §4). It isn't waited for here, so
// each page still shows its own loading state.
export default function ClassLayout({ children, params }: LayoutProps<"/classes/[id]">) {
  return <ClassRole rights={params.then(({ id }) => rightsIn(id))}>{children}</ClassRole>;
}

async function rightsIn(courseId: string) {
  const user = await getCurrentUser();
  const access = user?.isTeacher ? await getClassAccess(courseId).catch(() => null) : null;
  return { canEdit: access?.canEdit ?? true, canChangeSettings: access?.canChangeSettings ?? true };
}
