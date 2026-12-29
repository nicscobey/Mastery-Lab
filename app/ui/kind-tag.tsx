import type { BoardActivity } from "@/app/ui/units-board";

/**
 * How an item's kind is shown (docs/ui-polish-dec21.md §4). "quiet": a small
 * gray icon and the kind's word, no colored pill (the default since Dec 21:
 * with ten kinds, the colored pills were noisy). "pill": the old colored
 * pills. One constant, so it's easy to switch back.
 */
const KIND_LOOK: "quiet" | "pill" = "quiet";

/** A lesson is kept as a lab, and has its own word and icon. */
type Kind = BoardActivity["kind"] | "lesson";

const KIND_WORD: Record<Kind, string> = {
  lesson: "Lesson",
  practice: "Practice",
  lab: "Lab",
  test: "Assessment",
  handin: "Hand-in",
  video: "Video",
  resource: "Resource",
  notes: "Notes",
  link: "Link",
  file: "File",
  heading: "Heading",
  text: "Text",
};

const PILL: Record<Kind, string> = {
  lesson: "bg-brand-50 text-brand-700",
  practice: "bg-accent-50 text-accent-700",
  lab: "bg-brand-50 text-brand-700",
  test: "bg-amber-50 text-amber-800",
  handin: "bg-fuchsia-50 text-fuchsia-800",
  video: "bg-sky-50 text-sky-800",
  notes: "bg-violet-50 text-violet-800",
  resource: "bg-violet-50 text-violet-800",
  link: "bg-violet-50 text-violet-800",
  file: "bg-violet-50 text-violet-800",
  heading: "bg-slate-100 text-slate-700",
  text: "bg-slate-100 text-slate-700",
};

/** 16 px line icons, one per kind (stroke only, in the text's color). */
const KIND_ICON: Record<Kind, React.ReactNode> = {
  // A graduation cap.
  lesson: <path d="M1.5 6 8 3l6.5 3L8 9zM4 7.3v3.4c1 1 2.5 1.5 4 1.5s3-.5 4-1.5V7.3M14.5 6v4" />,
  // A target: practice until proficient.
  practice: (
    <>
      <circle cx="8" cy="8" r="6" />
      <circle cx="8" cy="8" r="2.5" />
    </>
  ),
  // A flask.
  lab: <path d="M6 2h4M6.5 2v4L3 13a1 1 0 0 0 .9 1.5h8.2A1 1 0 0 0 13 13L9.5 6V2" />,
  // A checklist.
  test: <path d="M3 4.5l1.2 1.2L6.5 3.5M3 10.5l1.2 1.2 2.3-2.2M9 5h4M9 11h4" />,
  // A page going into a tray.
  handin: <path d="M8 2v7M5.5 6.5 8 9l2.5-2.5M2.5 10v3a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3" />,
  // A play button.
  video: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <path d="M7 6v4l3-2z" />
    </>
  ),
  // An open book.
  resource: <path d="M8 4.5C6.5 3.3 4.5 3 2.5 3v9.5c2 0 4 .3 5.5 1.5 1.5-1.2 3.5-1.5 5.5-1.5V3c-2 0-4 .3-5.5 1.5zM8 4.5V14" />,
  // A page with lines and a blank to fill in.
  notes: <path d="M3.5 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM5 5h6M5 8h2.500M9.500 8H11M5 11h6" />,
  // A chain link.
  link: <path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.6.6M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.6-.6" />,
  // A page with a folded corner.
  file: <path d="M9 2H4.5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5.5zM9 2v3.5h3.5" />,
  heading: <path d="M4 3v10M12 3v10M4 8h8" />,
  text: <path d="M3 4h10M3 8h10M3 12h6" />,
};

/** A kind's icon by itself (menus). */
export function KindIcon({ kind, className = "size-5" }: { kind: Kind; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {KIND_ICON[kind]}
    </svg>
  );
}

export function KindTag({
  kind,
  tile = false,
  width = "sm:w-24",
  word: own,
}: {
  kind: Kind;
  testKind?: "quiz" | "test";
  /** In a list of work: the icon in navy. */
  tile?: boolean;
  width?: string;
  /** Another word for the kind (students see "Quiz" or "Test", not "Assessment"). */
  word?: string;
}) {
  const word = own ?? KIND_WORD[kind];
  if (KIND_LOOK === "pill") {
    return <span className={`inline-block w-24 rounded-md px-2 py-0.5 text-center text-xs font-semibold ${PILL[kind]}`}>{word}</span>;
  }
  return (
    <span className={`inline-flex ${tile ? "sm:w-30" : width} shrink-0 items-center gap-2 text-xs font-medium text-slate-600`}
      title={word} data-kind-tag={kind}>
      {tile ? (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md text-navy">
          <KindIcon kind={kind} />
        </span>
      ) : (
        <KindIcon kind={kind} className="size-4" />
      )}
      {/* At phone width only the icon shows, so the title has room; the word is still read out. */}
      <span className="sr-only sm:not-sr-only">{word}</span>
    </span>
  );
}

