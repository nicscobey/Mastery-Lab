"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { SearchIcon } from "@/app/ui/admin/people-list";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { Closes } from "@/app/ui/home/times";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { classWords, moveSays, periodsAndStudents, teacherHas, type AdminClass, type AdminTeacher } from "@/lib/admin-classes";
import { moveClasses } from "@/lib/admin-classes-actions";
import { calledName } from "@/lib/admin-people";

/** "Who will teach these classes?", and what changes for everyone. */
export function MoveClasses({ classes, teachers, onOnly, onClose, onMoved }: {
  classes: AdminClass[];
  teachers: AdminTeacher[];
  /** Leaves out the ones that can't move now. */
  onOnly: (classes: AdminClass[]) => void;
  onClose: () => void;
  onMoved: (batch: string, to: string) => void;
}) {
  const router = useRouter();
  const [find, setFind] = useState("");
  const [toId, setToId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // A test may have started, or ended, since the list was opened.
  useEffect(() => router.refresh(), [router]);

  const testing = classes.filter((c) => c.test);
  const free = classes.filter((c) => !c.test);
  const title = `Move ${classWords(classes)}`;
  if (testing.length > 0) {
    return (
      <PopUp
        title={title}
        onClose={onClose}
        testId="move-classes"
        strip={
          <>
            <button type="button" className={secondaryButtonClass} onClick={onClose}>
              {free.length > 0 ? "Cancel" : "Close"}
            </button>
            {free.length > 0 && (
              <button type="button" className={primaryButtonClass} onClick={() => onOnly(free)}>
                Move only {classWords(free)}
              </button>
            )}
          </>
        }
      >
        <div className="space-y-4 text-sm">
          {testing.map((c) => (
            <Message key={c.id} kind="warn" title={`${c.name} can’t move right now.`}>
              <p>
                {c.test!.period} is taking {c.test!.title}, which <Closes at={c.test!.until} />. Try again after that.
              </p>
            </Message>
          ))}
          {free.length > 0 && (
            <p>
              {free.length === 1 ? `${free[0].name} has no test going on, so it can move now.` : "The other classes have no test going on, so they can move now."}
            </p>
          )}
        </div>
      </PopUp>
    );
  }

  const has = new Set(classes.map((c) => c.teacherId));
  const others = teachers.filter((t) => !has.has(t.id));
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = others.filter((t) => words.every((w) => t.name.toLowerCase().includes(w)));
  const to = others.find((t) => t.id === toId) ?? null;
  const from = [...new Set(classes.map((c) => calledName(c.teacher)))];
  const move = () =>
    start(async () => {
      if (!to) return;
      setError(null);
      const r = await moveClasses(classes.map((c) => c.id), to.id).catch(() => ({ batch: undefined, error: "Couldn’t move them. Check your connection and try again." }));
      if (r.batch) onMoved(r.batch, to.name);
      else setError(r.error ?? null);
    });
  return (
    <PopUp
      title={title}
      onClose={onClose}
      testId="move-classes"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={!to || pending} aria-busy={pending} onClick={move}>
            {pending ? "Moving…" : to ? `Move to ${calledName(to.name)}` : "Pick a teacher"}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <ul className="max-h-48 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-itemline">
          {classes.map((c) => (
            <li key={c.id} className="px-3 py-2 wrap-anywhere">
              <span className="block font-semibold">{c.name}</span>
              <span className="block text-slate-600">
                {periodsAndStudents(c)} · with {c.teacher} now
              </span>
            </li>
          ))}
        </ul>
        <fieldset>
          <legend className="mb-1.5 font-semibold">Who will teach {classes.length === 1 ? "this class" : "these classes"}?</legend>
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
              <SearchIcon />
            </span>
            <input type="search" className="box-input block w-full py-2 pr-3 pl-9" aria-label="Find a teacher" placeholder="Find a teacher" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
          <div className="mt-2 max-h-64 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-itemline">
            {shown.map((t) => (
              <label key={t.id} className="flex min-h-11 flex-wrap items-center gap-x-3 px-3 py-1.5">
                <input type="radio" name="new-teacher" checked={toId === t.id} onChange={() => setToId(t.id)} />
                <span className="min-w-0 flex-1 font-medium wrap-anywhere">{t.name}</span>
                <span className="text-slate-600">{teacherHas(t)}</span>
              </label>
            ))}
            {shown.length === 0 && <p className="px-3 py-2.5 text-slate-600">No teacher with that name. You can invite one from People.</p>}
          </div>
        </fieldset>
        <div aria-live="polite">
          {to && (
            <>
              <p className="mb-1.5 font-semibold">What happens</p>
              <ul className="list-disc space-y-1.5 pl-5">
                {moveSays(classes.length, from, calledName(to.name)).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}
