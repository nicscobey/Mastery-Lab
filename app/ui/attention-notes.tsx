import { Fragment } from "react";
import { LocalTime } from "@/app/ui/local-time";

/** One reason in words; missing work adds its due date in the viewer's time zone: "Missing: Moles practice (due Dec 3)". */
export function AttentionNote({ note }: { note: { text: string; dueAt: string | null } }) {
  return (
    <>
      {note.text}
      {note.dueAt && (
        <>
          {" "}
          <span className="whitespace-nowrap">
            (due <LocalTime value={note.dueAt} monthDay />)
          </span>
        </>
      )}
    </>
  );
}

/** Several reasons, each in a yellow label (Late in its blue); read aloud with " · " between them. */
export function AttentionNotes({ notes }: { notes: { text: string; dueAt: string | null }[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {notes.map((n, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="sr-only"> · </span>}
          <span className={n.text.startsWith("Late") ? "tag-late" : "grades-label grades-notice"}>
            <AttentionNote note={n} />
          </span>
        </Fragment>
      ))}
    </span>
  );
}
