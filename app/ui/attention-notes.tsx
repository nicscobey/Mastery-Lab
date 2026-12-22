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

/** Several reasons on one line, separated by " · ". */
export function AttentionNotes({ notes }: { notes: { text: string; dueAt: string | null }[] }) {
  return (
    <>
      {notes.map((n, i) => (
        <Fragment key={i}>
          {i > 0 && " · "}
          <AttentionNote note={n} />
        </Fragment>
      ))}
    </>
  );
}
