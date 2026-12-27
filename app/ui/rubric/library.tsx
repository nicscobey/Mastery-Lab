"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { MenuLine } from "@/app/ui/menu";
import { PageTop, backLinkClass, pageTitleClass } from "@/app/ui/page-top";
import { PopUp } from "@/app/ui/pop-up";
import { DotsIcon, Segments } from "@/app/ui/rubric/editor";
import { ShareRubric } from "@/app/ui/rubric/share";
import { downloadRubric, RubricSpreadsheet } from "@/app/ui/rubric/spreadsheet";
import { RubricToRead } from "@/app/ui/rubric/view";
import { ToastProvider, useToast } from "@/app/ui/toast";
import { classPath, handInPath, newRubricPath, printRubricPath, rubricPath } from "@/lib/paths";
import { copyRubric, deleteRubric, setRubricArchived } from "@/lib/rubric-actions";
import type { LibraryRubric, SharedRubric, Teacher } from "@/lib/rubric-data";
import { plainNumber, rubricLine, rubricTotal } from "@/lib/rubric";

// A class's rubrics (docs/rubrics-design.md): its own, what other teachers
// shared, and the ones put away.

type Props = { courseId: string; className: string; rubrics: LibraryRubric[]; shared: SharedRubric[]; teachers: Teacher[]; classes: { id: string; name: string }[] };
type Tab = "here" | "teachers" | "away";
const link = "font-medium text-brand-700 underline-offset-2 hover:underline";

export function RubricLibrary(props: Props) {
  return (
    <ToastProvider>
      <Library {...props} />
    </ToastProvider>
  );
}

function Library({ courseId, className, rubrics, shared, teachers, classes }: Props) {
  const [tab, setTab] = useState<Tab>("here");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<{ what: "share"; rubric: LibraryRubric } | { what: "see"; rubric: SharedRubric } | { what: "file" } | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const here = rubrics.filter((r) => !r.archived);
  const away = rubrics.filter((r) => r.archived);
  const matches = (name: string) => name.toLowerCase().includes(find.trim().toLowerCase());
  const list = (tab === "away" ? away : here).filter((r) => matches(r.rubric.name));
  const others = shared.filter((r) => matches(r.rubric.name) || matches(r.teacher));

  const run = (action: () => Promise<{ error?: string }>, done: string) =>
    start(async () => {
      const r = await action();
      toast({ message: r.error ?? done });
      if (!r.error) router.refresh();
    });
  const take = (r: SharedRubric) => run(() => copyRubric(courseId, r.id, [courseId]), `“${r.rubric.name}” is in this class now.`);

  return (
    <>
      <PageTop>
        <Link href={classPath(courseId)} className={backLinkClass}>
          &larr; {className}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h1 className={pageTitleClass}>Rubrics</h1>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen({ what: "file" })}>
              Add from a spreadsheet
            </button>
            <Link href={newRubricPath(courseId)} className={primaryButtonClass}>
              New rubric
            </Link>
          </div>
        </div>
      </PageTop>
      <div className="space-y-4" aria-busy={pending}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segments<Tab>
            label="Show"
            value={tab}
            choices={[["here", `This class (${here.length})`], ["teachers", `From other teachers (${shared.length})`], ["away", `Put away (${away.length})`]]}
            onChange={setTab}
          />
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a rubric" placeholder="Find a rubric" className="box-input w-full px-3 sm:w-64" />
        </div>
        {tab === "teachers" ? (
          others.length === 0 ? (
            <Empty>{find ? "No rubric matches that." : "When another teacher shares a rubric with you, it shows here."}</Empty>
          ) : (
            <div className="table-box">
              <table className="site-table w-full text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="px-3 py-2">Rubric</th>
                    <th scope="col" className="px-3 py-2">Made by</th>
                    <th scope="col" className="px-3 py-2"><span className="sr-only">Look or copy</span></th>
                  </tr>
                </thead>
                <tbody>
                  {others.map((r) => (
                    <tr key={r.id} data-testid="shared-rubric">
                      <th scope="row" className="px-3 py-2.5 font-semibold">
                        {r.rubric.name}
                        <span className="block font-normal text-slate-600">{rubricLine(r.rubric)}</span>
                      </th>
                      <td className="px-3 py-2.5">{r.teacher}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap justify-end gap-2">
                          <button type="button" className={smallSecondaryButtonClass} aria-label={`See ${r.rubric.name}`} onClick={() => setOpen({ what: "see", rubric: r })}>
                            See it
                          </button>
                          <button type="button" className={smallSecondaryButtonClass} aria-label={`Copy ${r.rubric.name} to this class`} disabled={pending} onClick={() => take(r)}>
                            Copy to this class
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : list.length === 0 ? (
          <Empty>
            {find
              ? "No rubric matches that."
              : tab === "away"
                ? "Rubrics you put away show here. You can bring them back."
                : "No rubrics yet. Make one, and use it on as many hand-ins and questions as you like."}
          </Empty>
        ) : (
          <div className="table-box sm:overflow-visible">
            <table className="site-table w-full text-sm">
              <thead>
                <tr>
                  <th scope="col" className="px-3 py-2">Rubric</th>
                  <th scope="col" className="px-3 py-2">Points</th>
                  <th scope="col" className="px-3 py-2">Used on</th>
                  <th scope="col" className="px-3 py-2">Shared with</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">More</span></th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} data-testid="rubric-line">
                    <th scope="row" className="px-3 py-2.5 font-semibold">
                      <Link href={rubricPath(courseId, r.id)} className={link}>
                        {r.rubric.name}
                      </Link>
                      {r.copiedFrom && <span className="block font-normal text-slate-600">Copied from {r.copiedFrom}</span>}
                    </th>
                    <td className="px-3 py-2.5 tabular-nums">{r.rubric.scoring === "feedback" ? "Feedback only" : plainNumber(rubricTotal(r.rubric))}</td>
                    <td className="px-3 py-2.5">
                      <UsedOn courseId={courseId} rubric={r} />
                    </td>
                    <td className="px-3 py-2.5">{sharedText(r, teachers)}</td>
                    <td className="px-1 py-1 text-right">
                      <RowMenu
                        courseId={courseId}
                        rubric={r}
                        disabled={pending}
                        onShare={() => setOpen({ what: "share", rubric: r })}
                        onCopy={() => run(() => copyRubric(courseId, r.id, [courseId]), "Copied.")}
                        onArchive={() => run(() => setRubricArchived(courseId, r.id, !r.archived), r.archived ? "Back in this class’s rubrics." : "Put away. Work that uses it keeps it.")}
                        onDelete={async () => {
                          const n = r.uses.length;
                          const yes = await askConfirm({ message: `Delete “${r.rubric.name}”? ${n ? `The ${n === 1 ? "work" : `${n} pieces of work`} it’s on keeps its own copy, scores included.` : "It isn’t used on anything."}`, action: "Delete rubric" });
                          if (yes) run(() => deleteRubric(courseId, r.id), "Deleted.");
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {open?.what === "file" && (
        <RubricSpreadsheet
          courseId={courseId}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            setTab("here");
            router.refresh();
          }}
        />
      )}
      {open?.what === "share" && (
        <ShareRubric
          rubric={open.rubric}
          classes={classes}
          teachers={teachers}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      )}
      {open?.what === "see" && (
        <PopUp
          size="wide"
          title={open.rubric.rubric.name}
          onClose={() => setOpen(null)}
          strip={
            <button
              type="button"
              className={primaryButtonClass}
              onClick={() => {
                take(open.rubric);
                setOpen(null);
              }}
            >
              Copy to this class
            </button>
          }
        >
          <p className="mb-2 text-sm text-slate-600">
            {open.rubric.teacher} · {rubricLine(open.rubric.rubric)}
          </p>
          <div className="panel">
            <RubricToRead rubric={open.rubric.rubric} />
          </div>
        </PopUp>
      )}
    </>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="panel px-4 py-6 text-sm text-slate-700">{children}</p>;

function sharedText(r: LibraryRubric, teachers: Teacher[]) {
  if (r.shared === "none") return "Only you";
  if (r.shared === "school") return "Everyone at school";
  const names = r.teachers.map((t) => teachers.find((x) => x.id === t)?.name ?? "A teacher");
  return names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(" and ");
}

function UsedOn({ courseId, rubric }: { courseId: string; rubric: LibraryRubric }) {
  const work = rubric.uses.filter((u) => u.kind === "handin");
  const questions = rubric.uses.length - work.length;
  if (rubric.uses.length === 0) return "Not used yet";
  return (
    <ul className="space-y-0.5">
      {work.slice(0, 3).map((u) => (
        <li key={u.id}>
          <Link href={handInPath(courseId, u.id, "settings")} className={link}>
            {u.title}
          </Link>
        </li>
      ))}
      {work.length > 3 && <li>and {work.length - 3} more</li>}
      {questions > 0 && <li>{questions === 1 ? "1 question" : `${questions} questions`}</li>}
    </ul>
  );
}

function RowMenu({ courseId, rubric, disabled, onShare, onCopy, onArchive, onDelete }: { courseId: string; rubric: LibraryRubric; disabled: boolean; onShare: () => void; onCopy: () => void; onArchive: () => void; onDelete: () => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const item = (text: string, run: () => void, extra = "") => (
    <button
      type="button"
      className={`menu-item ${extra}`}
      disabled={disabled}
      onClick={() => {
        ref.current?.removeAttribute("open");
        run();
      }}
    >
      {text}
    </button>
  );
  return (
    <details ref={ref} className="relative inline-block text-left">
      <summary className="icon-button cursor-pointer list-none text-navy [&::-webkit-details-marker]:hidden" aria-label={`More for ${rubric.rubric.name}`}>
        <DotsIcon />
      </summary>
      <div className="menu menu-sheet paper absolute right-0 z-30 mt-1 w-72">
        <Link href={rubricPath(courseId, rubric.id)} className="menu-item">
          Open and change
        </Link>
        {item("Make a copy here", onCopy)}
        {!rubric.archived && item("Share or copy to a class…", onShare)}
        {item("Download as a spreadsheet", () => downloadRubric(rubric.rubric))}
        <a href={printRubricPath(rubric.id)} target="_blank" rel="noreferrer" className="menu-item">
          Print
        </a>
        <MenuLine />
        {item(rubric.archived ? "Bring back" : "Put away", onArchive)}
        {item("Delete…", onDelete, "menu-remove")}
      </div>
    </details>
  );
}
