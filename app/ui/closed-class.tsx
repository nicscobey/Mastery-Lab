"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, createContext, useContext, useEffect, useState } from "react";
import { LocalTime } from "@/app/ui/local-time";
import { classUnitsPath } from "@/lib/paths";

// A closed class (docs/school-years-design.md §7): its teacher opens
// everything and changes nothing. The database refuses every change; this
// says so on the pages inside the class, and stops their boxes and buttons.

export type ClosedInfo = { id: string; name: string; closedAt: string } | null;
const ClosedContext = createContext<ClosedInfo>(null);

/** The page is inside a class that's closed. */
export const useClassClosed = () => useContext(ClosedContext) !== null;

/** The class's own tabs say it's closed in their header. */
const TAB = /^\/classes\/[^/]+(\/(units|materials|overview|students|grades|syllabus|settings))?$/;
/** Pages that are all boxes and buttons for changing something. */
const EDITS = /^\/classes\/[^/]+\/(skills|resources|rubrics|labs|import|copy|periods|practice\/(new|[^/]+\/edit)|tests\/new)(\/|$)/;

export function ClosedClass({ info, children }: { info: Promise<ClosedInfo>; children: React.ReactNode }) {
  const [closed, setClosed] = useState<ClosedInfo>(null);
  const [path, setPath] = useState("");
  useEffect(() => {
    let on = true;
    info.then((c) => on && setClosed(c), () => {});
    return () => {
      on = false;
    };
  }, [info]);
  return (
    <ClosedContext.Provider value={closed}>
      {/* The address is only known in the browser, so it's read apart: the page doesn't wait for it. */}
      <Suspense fallback={null}>
        <Path tell={setPath} />
      </Suspense>
      {closed && path && !TAB.test(path) && (
        <p className="border-b border-slate-400 bg-weekgray px-4 py-2 text-sm sm:px-6 lg:px-10 print:hidden" role="status" data-testid="closed-bar">
          <LockIcon className="mr-1.5 inline size-4 align-[-3px]" />
          <b>
            <Link href={classUnitsPath(closed.id)} className="underline underline-offset-2">
              {closed.name}
            </Link>{" "}
            closed <LocalTime value={closed.closedAt} dateOnly />.
          </b>{" "}
          Look at anything. Nothing here can change.
        </p>
      )}
      <fieldset disabled={closed !== null && EDITS.test(path)} data-class-closed={closed ? "" : undefined} className="contents">
        {children}
      </fieldset>
    </ClosedContext.Provider>
  );
}

function Path({ tell }: { tell: (path: string) => void }) {
  const path = usePathname();
  useEffect(() => tell(path), [path, tell]);
  return null;
}

export function LockIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M4.5 9h11v8h-11zM7 9V6a3 3 0 0 1 6 0v3" />
    </svg>
  );
}
