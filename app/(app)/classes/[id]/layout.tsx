import { ClosedClass, type ClosedInfo } from "@/app/ui/closed-class";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// Every page in a class learns whether the class is closed, without waiting for it.
export default function ClassLayout({ children, params }: LayoutProps<"/classes/[id]">) {
  return <ClosedClass info={params.then(({ id }) => closedInfo(id))}>{children}</ClosedClass>;
}

/** For its teacher; a student's pages say it themselves. */
async function closedInfo(id: string): Promise<ClosedInfo> {
  if (!isUuid(id)) return null;
  const user = await getCurrentUser();
  if (!user?.isTeacher) return null;
  const { data } = await (await createClient()).from("courses").select("id, name, closed_at").eq("id", id).eq("teacher_id", user.id).not("closed_at", "is", null).maybeSingle();
  return data && { id: data.id as string, name: data.name as string, closedAt: data.closed_at as string };
}
