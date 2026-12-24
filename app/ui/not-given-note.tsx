import { createClient } from "@/lib/supabase/server";
import { rowsFor } from "@/lib/supabase/rows";
import { nameList } from "@/lib/who";

/** Under a period's results: the students in it who weren't given this work, so nobody looks missing from the list. `period`: named when the list is about several. */
export async function NotGivenNote({ assignmentId, period = null }: { assignmentId: string; period?: string | null }) {
  const supabase = await createClient();
  const { data: without } = await supabase.from("work_not_given").select("student_id, class_id").eq("assignment_id", assignmentId);
  if (!without?.length) return null;
  const ids = without.map((w) => w.student_id as string);
  const [here, names] = await Promise.all([
    rowsFor(ids, (some) => supabase.from("class_enrollments").select("student_id").eq("class_id", without[0].class_id as string).eq("status", "active").in("student_id", some).order("student_id")),
    rowsFor(ids, (some) => supabase.from("profiles").select("id, display_name").in("id", some).order("id")),
  ]);
  const active = new Set((here.data ?? []).map((e) => e.student_id as string));
  const list = (names.data ?? []).filter((p) => active.has(p.id as string)).map((p) => p.display_name as string);
  if (list.length === 0) return null;
  return (
    <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600" data-testid="not-given-note">
      Not given {period ? `in ${period} ` : ""}to {nameList(list.sort((a, b) => a.localeCompare(b)))}.
    </p>
  );
}
