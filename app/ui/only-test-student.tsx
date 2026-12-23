import { ResetAndEdit } from "@/app/ui/reset-and-edit";
import { Message } from "@/app/ui/message";
import { createClient } from "@/lib/supabase/server";

/**
 * On an item only the Test student has started: says so, and offers to reset
 * it so the item can be edited (docs/student-view-design.md). Nothing once a
 * real student has started: then it locks as always.
 */
export async function OnlyTestStudent({
  kind,
  itemId,
  periods,
}: {
  kind: "practice" | "test" | "video" | "lab" | "handin";
  itemId: string;
  periods: { id: string; label: string }[];
}) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("only_test_student_started", { p_kind: kind, p_item_id: itemId });
  const ids = error ? [] : ((data as string[] | null) ?? []);
  if (ids.length === 0) return null;
  const labels = periods.filter((p) => ids.includes(p.id)).map((p) => p.label);
  return (
    <div className="mt-4" data-testid="only-test-student">
      <Message kind="info">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>Only the Test student has started this, from student view. None of your students have.</p>
          <ResetAndEdit periodIds={ids} where={labels.join(" and ") || "this class"} />
        </div>
      </Message>
    </div>
  );
}
