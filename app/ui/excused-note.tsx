import { Message } from "@/app/ui/message";
import type { EndedClass } from "@/lib/student-pages-data";

/** On an item's page, for a student their teacher excused from it (docs/letter-grades-semesters-design.md). */
export function ExcusedNote({ what, still, className = "" }: { what: string; /** What they can still do. */ still?: string; className?: string }) {
  return (
    <Message kind="info" role="status" className={className} testId="excused-note">
      <p>
        <span className="font-semibold">Excused.</span> Your teacher excused you from this {what}: it won&rsquo;t count toward your grade.
        {still && ` ${still}`}
      </p>
    </Message>
  );
}

/** For work a student can't hand in any more, because its semester is closed (step 6). */
export function LateClosedNote({ what, ended = null, className = "" }: { what: string; /** The whole class has ended. */ ended?: EndedClass | null; className?: string }) {
  if (ended) {
    return (
      <Message kind="info" role="status" className={className} testId="late-closed">
        <p>
          <span className="font-semibold">This class has ended.</span> You can&rsquo;t {what} any more.
        </p>
      </Message>
    );
  }
  return (
    <Message kind="warn" role="status" className={className} testId="late-closed">
      <p>
        <span className="font-semibold">The semester this counted in is closed.</span> You can&rsquo;t {what} any more. Talk to your teacher if you think that&rsquo;s a mistake.
      </p>
    </Message>
  );
}
