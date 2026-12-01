import { StatusBadge } from "@/app/ui/student-class-list";

export function ReviewStatusBadge({ status, archived }: { status: "draft" | "published"; archived: boolean }) {
  if (archived) return <StatusBadge tone="slate">Archived</StatusBadge>;
  return status === "published" ? (
    <StatusBadge tone="emerald">Published</StatusBadge>
  ) : (
    <StatusBadge tone="amber">Draft</StatusBadge>
  );
}

export function ModeBadge({ mode }: { mode: "formative" | "graded" }) {
  return mode === "graded" ? <StatusBadge tone="amber">Graded</StatusBadge> : <StatusBadge tone="slate">Practice</StatusBadge>;
}
