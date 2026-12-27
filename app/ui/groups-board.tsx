"use client";

import Link from "next/link";
import { useClassRole } from "@/app/ui/class-role";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { GiveListWork } from "@/app/ui/give-list-work";
import { GroupSetPopUp } from "@/app/ui/group-set-pop-up";
import { LocalTime } from "@/app/ui/local-time";
import { MenuLine } from "@/app/ui/menu";
import { Message } from "@/app/ui/message";
import { MixUp } from "@/app/ui/mix-up";
import { CloseIcon } from "@/app/ui/pop-up";
import { useLeaving } from "@/app/ui/save-changes";
import { useToast } from "@/app/ui/toast";
import { firstNameOf } from "@/lib/class-overview";
import { isPicking, moveStudent, seenLine, setLine, type Group, type GroupsData, type GroupSet } from "@/lib/groups";
import { changeList, deleteGroupSet, editGroups, saveMixed, type GroupEdit, type GroupsResult } from "@/lib/groups-actions";
import type { ListWork } from "@/lib/list-work";
import { stillTogether } from "@/lib/mix-groups";
import { classGroupsPath, printGroupsPath } from "@/lib/paths";
import { nameList, students as count, type Kid } from "@/lib/who";

// The Groups side of a class's Students tab (docs/some-students-design.md §4):
// tables and teams on cards, where a student moves by dragging or by picking
// the name and then the place, and the teacher's own lists.

const askToLeave = () => askConfirm({ message: "Leave without saving the new groups?", action: "Leave", stay: "Keep them", danger: true });
const NO_ANSWER = "Couldn't reach STEMwise. Check your connection, then try again.";

export function GroupsBoard({
  views,
  courseId,
  periods,
  period,
  data,
  selectedId,
  work,
  now,
  coTaught,
  canEdit,
}: {
  /** "Class list | Groups". */
  views: React.ReactNode;
  courseId: string;
  periods: { id: string; label: string }[];
  period: { id: string; label: string };
  data: GroupsData;
  selectedId: string | null;
  /** The class's work for "Give these 5 some work", for each list. */
  work: Record<string, ListWork[]>;
  now: number;
  /** Someone else teaches the class too, and sees these. */
  coTaught: boolean;
  /** A helper looks at the groups; so does everyone once the class is closed. */
  canEdit: boolean;
}) {
  const router = useRouter();
  const [making, setMaking] = useState(false);
  // Mixed groups not saved yet: another period would lose them.
  const [drafting, setDrafting] = useState(false);
  // New tables open "Mix them up" straight away.
  const [mixFirst, setMixFirst] = useState<string | null>(null);
  const set = data.sets.find((s) => s.id === selectedId) ?? data.sets[0] ?? null;
  const shared = data.sets.filter((s) => s.kind !== "list");
  const lists = data.sets.filter((s) => s.kind === "list");

  const nav = (title: string, sets: GroupSet[]) =>
    sets.length > 0 && (
      <nav aria-label={title} className="pt-3">
        <h3 className="px-4 pb-1 text-sm font-semibold text-slate-600">{title}</h3>
        <ul>
          {sets.map((s) => (
            <li key={s.id}>
              <Link
                href={classGroupsPath(courseId, { period: period.id, set: s.id })}
                scroll={false}
                aria-current={s.id === set?.id ? "page" : undefined}
                className={`block border-l-4 px-3 py-2 text-sm hover:bg-gray ${s.id === set?.id ? "border-greenline bg-gray font-bold" : "border-transparent font-semibold"}`}
              >
                <span className="block [overflow-wrap:anywhere]">{s.name}</span>
                <span className="block font-normal text-slate-600">{setLine(s, data.students.length, now)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {views}
        {periods.length > 1 && (
          <label className="flex items-center gap-2 text-sm font-semibold">
            Period
            <select className="box-input px-2 font-normal" value={period.id} disabled={drafting} onChange={(e) => router.push(classGroupsPath(courseId, { period: e.target.value, set: set?.id }), { scroll: false })}>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <section className="panel overflow-hidden" aria-label="All groups">
          {nav("Tables and teams", shared)}
          {nav(coTaught ? "Lists only teachers see" : "Lists only you see", lists)}
          {data.sets.length === 0 && <p className="p-4 pb-1 text-sm text-slate-600">No groups in this class yet.</p>}
          {canEdit ? (
            <div className="mt-2 border-t border-itemline p-3">
              <button type="button" className={`${primaryButtonClass} w-full`} onClick={() => setMaking(true)}>
                New groups
              </button>
            </div>
          ) : (
            <div className="pb-3" />
          )}
        </section>
        {set ? (
          <SetPanel key={`${set.id}:${period.id}`} courseId={courseId} period={period} data={data} set={set} work={work[set.id] ?? []} now={now} mixFirst={mixFirst === set.id} onMixed={() => setMixFirst(null)} onDraft={setDrafting} coTaught={coTaught} canEdit={canEdit} />
        ) : !canEdit ? (
          <div className="empty-state px-5 py-8 text-sm">Lab tables, project teams and lists show here once a teacher of this class makes them.</div>
        ) : (
          <div className="empty-state px-5 py-8 text-sm">
            <p className="font-semibold">Make lab tables, project teams, or a list just for you.</p>
            <p className="mt-1 text-slate-600">We can mix the class into groups by level, and you can give a list its own work.</p>
          </div>
        )}
      </div>
      {making && (
        <GroupSetPopUp
          courseId={courseId}
          set={null}
          onClose={() => setMaking(false)}
          onSaved={(id, kind) => {
            setMaking(false);
            if (kind === "tables" && data.students.length > 1) setMixFirst(id);
            router.push(classGroupsPath(courseId, { period: period.id, set: id }), { scroll: false });
          }}
        />
      )}
    </div>
  );
}

function SetPanel({
  courseId,
  period,
  data,
  set,
  work,
  now,
  mixFirst,
  onMixed,
  onDraft,
  coTaught,
  canEdit,
}: {
  courseId: string;
  period: { id: string; label: string };
  data: GroupsData;
  set: GroupSet;
  work: ListWork[];
  now: number;
  mixFirst: boolean;
  onMixed: () => void;
  onDraft: (waiting: boolean) => void;
  coTaught: boolean;
  canEdit: boolean;
}) {
  // Deleting reaches every period, so it takes a teacher who has them all.
  const { canChangeSettings } = useClassRole();
  const router = useRouter();
  const toast = useToast();
  const [popUp, setPopUp] = useState<"mix" | "change" | "give" | null>(mixFirst ? "mix" : null);
  const [draft, setDraft] = useState<Group[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [saved, setSaved] = useOptimistic(set.groups);
  const closePopUp = () => {
    setPopUp(null);
    onMixed();
  };
  useLeaving(draft !== null, askToLeave, true);
  useEffect(() => onDraft(draft !== null), [draft, onDraft]);
  // A move shows before it's saved: closing the page in between would lose it.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const kids = new Map(data.students.map((k) => [k.id, k]));
  const groups = draft ?? saved;
  const inOne = new Set(groups.flatMap((g) => g.students));
  const left = data.students.filter((k) => !inOne.has(k.id));

  const run = (action: () => Promise<GroupsResult>, after?: () => void, first?: () => void) =>
    start(async () => {
      first?.();
      setError(null);
      try {
        const r = await action();
        if (r.error) setError(r.error);
        // With the page's new groups, so the old ones never show in between.
        else if (after) startTransition(after);
      } catch {
        setError(NO_ANSWER);
      }
    });
  const edit = (change: GroupEdit, shown?: Group[]) =>
    run(
      () => editGroups(courseId, set.id, period.id, change),
      undefined,
      () => shown && setSaved(shown),
    );
  /** `to`: a place in the list; -1: out of the groups. */
  const move = (student: string, to: number) => {
    const next = moveStudent(groups, student, to);
    if (draft) return setDraft(next);
    const group = to < 0 ? null : groups[to].id;
    if (to >= 0 && !group) return;
    edit({ is: "move", student, to: group }, next);
  };

  const remove = async () => {
    const list = set.kind === "list";
    const yes = await askConfirm({
      message: `Delete ${set.name}?`,
      points: list
        ? ["The list goes away in every period.", "Work you gave to only these students stays theirs."]
        : ["These groups go away in every period.", "Students and their work stay as they are."],
      action: list ? "Delete list" : "Delete groups",
      danger: true,
    });
    if (!yes) return;
    run(
      () => deleteGroupSet(courseId, set.id),
      () => {
        toast({ message: `${set.name} is deleted.` });
        router.replace(classGroupsPath(courseId, { period: period.id }), { scroll: false });
      },
    );
  };
  const together = draft ? stillTogether(draft.map((g) => g.students), data.apart) : [];
  const nameOf = (id: string) => kids.get(id)?.name ?? "";

  return (
    <section className="panel" aria-labelledby="set-name" aria-busy={busy}>
      <header className="bar flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h2 id="set-name" className="text-lg font-bold [overflow-wrap:anywhere]">
            {set.name}
          </h2>
          <p className="text-sm text-slate-600">{seenLine(set, coTaught)}</p>
        </div>
        {!draft && (
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && set.kind === "tables" && data.students.length > 1 && (
              <button type="button" className={smallSecondaryButtonClass} onClick={() => setPopUp("mix")}>
                Mix them up
              </button>
            )}
            {set.kind === "tables" && groups.length > 0 && (
              <Link href={printGroupsPath(set.id, period.id)} target="_blank" className={smallSecondaryButtonClass}>
                Print a seating list
              </Link>
            )}
            {canEdit && set.kind !== "list" && left.length > 0 && (set.kind === "pick" || groups.length > 0) && (
              <button type="button" className={smallSecondaryButtonClass} disabled={busy} onClick={() => edit({ is: "place" })}>
                {groups.length > 0 ? `Place the other ${left.length}` : `Place all ${left.length}`}
              </button>
            )}
            {canEdit && <SetMenu
              name={set.name}
              items={[
                { label: set.kind === "list" ? "Rename" : set.kind === "pick" ? "Change name, size or last day" : "Change name or who sees it", go: () => setPopUp("change") },
                ...(set.kind === "list" ? [] : [{ label: "Add a group", go: () => edit({ is: "add" }) }]),
              ]}
              remove={canChangeSettings ? { label: set.kind === "list" ? "Delete list" : "Delete groups", go: () => void remove() } : null}
            />}
          </div>
        )}
      </header>
      <div className="space-y-4 p-4">
        {error && (
          <Message kind="bad" role="alert">
            {error}
          </Message>
        )}
        {draft && (
          <Message kind="warn" title="These groups aren’t saved yet" testId="mix-draft">
            <p>Move anyone you like first. {set.studentsSee && set.groups.length > 0 && "Until you save, students see the old groups."}</p>
            {together.length > 0 && <p className="mt-1">There weren’t enough groups to keep apart {nameList(together.map(([a, b]) => `${nameOf(a)} and ${nameOf(b)}`))}.</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={smallPrimaryButtonClass}
                disabled={busy}
                aria-busy={busy}
                onClick={() =>
                  run(
                    () => saveMixed(courseId, set.id, period.id, draft, set.groups),
                    () => {
                      setDraft(null);
                      toast({ message: `${set.name}: the new groups are saved.` });
                    },
                  )
                }
              >
                {busy ? "Saving…" : "Save these groups"}
              </button>
              <button type="button" className={smallSecondaryButtonClass} disabled={busy} onClick={() => setPopUp("mix")}>
                Mix again
              </button>
              <button
                type="button"
                className={smallSecondaryButtonClass}
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setError(null);
                }}
              >
                {set.groups.length > 0 ? "Keep the old groups" : "Cancel"}
              </button>
            </div>
          </Message>
        )}
        {set.kind === "pick" && set.pickUntil && (
          <Message kind="info">
            {isPicking(set, now) ? (
              <>
                Students are picking their own teams until <LocalTime value={set.pickUntil} weekday />. Up to {set.maxSize} on each.{" "}
              </>
            ) : (
              <>
                Picking ended <LocalTime value={set.pickUntil} weekday />. Up to {set.maxSize} on each.{" "}
              </>
            )}
            {canEdit && (
              <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setPopUp("change")}>
                Change
              </button>
            )}
          </Message>
        )}
        {data.students.length === 0 ? (
          <p className="text-sm text-slate-600">No students in {period.label} yet.</p>
        ) : set.kind === "list" ? (
          <ListOf
            set={set}
            kids={data.students}
            busy={busy}
            canEdit={canEdit}
            change={(ids, on) => run(() => changeList(courseId, set.id, period.id, ids, on))}
            give={() => setPopUp("give")}
          />
        ) : (
          <Cards
            groups={groups}
            left={left}
            kids={kids}
            max={set.maxSize}
            busy={busy}
            canEdit={canEdit}
            move={move}
            rename={(i, name) => (draft ? setDraft(draft.map((g, j) => (j === i ? { ...g, name } : g))) : groups[i].id && edit({ is: "rename", group: groups[i].id, name }, groups.map((g, j) => (j === i ? { ...g, name } : g))))}
            remove={(i) => (draft ? setDraft(draft.filter((_, j) => j !== i)) : groups[i].id && edit({ is: "remove", group: groups[i].id }, groups.filter((_, j) => j !== i)))}
            empty={
              set.kind === "pick"
                ? "No teams yet. The first student to pick starts one."
                : !canEdit
                  ? "No groups in this period yet."
                : "No groups in this period yet. Use “Mix them up”, or add a group and move students in."
            }
          />
        )}
      </div>
      {popUp === "mix" && (
        <MixUp
          courseId={courseId}
          classId={period.id}
          set={set}
          students={data.students}
          apart={data.apart}
          onClose={closePopUp}
          onMade={(made) => {
            setError(null);
            setDraft(made);
            closePopUp();
          }}
        />
      )}
      {popUp === "change" && <GroupSetPopUp courseId={courseId} set={set} onClose={closePopUp} onSaved={closePopUp} />}
      {popUp === "give" && <GiveListWork courseId={courseId} set={set} period={period} kids={data.students} work={work} onClose={closePopUp} />}
    </section>
  );
}

function SetMenu({ name, items, remove }: { name: string; items: { label: string; go: () => void }[]; remove: { label: string; go: () => void } | null }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const item = (x: { label: string; go: () => void }, danger = false) => (
    <button
      key={x.label}
      type="button"
      role="menuitem"
      className={`menu-item ${danger ? "menu-remove" : ""}`}
      onClick={() => {
        ref.current?.removeAttribute("open");
        x.go();
      }}
    >
      {x.label}
    </button>
  );
  return (
    <details ref={ref} className="relative">
      <summary aria-label={`More for ${name}`} className="icon-button cursor-pointer list-none text-lg font-bold [&::-webkit-details-marker]:hidden">
        ⋯
      </summary>
      <div role="menu" className="menu menu-sheet paper absolute right-0 z-40 mt-2 w-72">
        {items.map((x) => item(x))}
        {remove && <MenuLine />}
        {remove && item(remove, true)}
      </div>
    </details>
  );
}

const Grip = () => (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="hidden size-4 shrink-0 opacity-70 [@media(pointer:fine)]:block" fill="currentColor">
    {[3.5, 8, 12.5].flatMap((y) => [5, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
  </svg>
);

function Cards({
  groups,
  left,
  kids,
  max,
  busy,
  canEdit,
  move,
  rename,
  remove,
  empty,
}: {
  groups: Group[];
  left: Kid[];
  kids: Map<string, Kid>;
  max: number | null;
  busy: boolean;
  canEdit: boolean;
  move: (student: string, to: number) => void;
  rename: (i: number, name: string) => void;
  remove: (i: number) => void;
  empty: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const moving = picked ? kids.get(picked) : undefined;
  const at = (id: string) => groups.findIndex((g) => g.students.includes(id));
  const put = (student: string, to: number) => {
    setPicked(null);
    setOver(null);
    if (kids.has(student) && at(student) !== to) move(student, to);
  };
  useEffect(() => {
    if (!picked) return;
    const stop = (e: KeyboardEvent) => e.key === "Escape" && setPicked(null);
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [picked]);

  const student = (id: string) => {
    const kid = kids.get(id);
    if (!kid) return null;
    if (!canEdit)
      return (
        <p key={id} className="rounded-md border border-box bg-white px-2.5 py-1.5 text-sm font-medium [overflow-wrap:anywhere]">
          {kid.name}
        </p>
      );
    const on = picked === id;
    return (
      <button
        key={id}
        type="button"
        draggable={!busy}
        aria-pressed={on}
        disabled={busy}
        onClick={() => setPicked(on ? null : id)}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", id);
          setPicked(null);
        }}
        onDragEnd={() => setOver(null)}
        className={`flex min-h-9 w-full cursor-grab items-center gap-2 rounded-md border px-2.5 py-1 text-left text-sm font-medium ${on ? "border-navy bg-navy text-white" : "border-box bg-white hover:border-navy"}`}
      >
        <Grip />
        <span className="min-w-0 [overflow-wrap:anywhere]">{kid.name}</span>
      </button>
    );
  };
  const drop = (to: number) => canEdit && ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(to);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      put(e.dataTransfer.getData("text/plain"), to);
    },
  });

  if (groups.length === 0) return <p className="text-sm text-slate-600">{empty}</p>;
  return (
    <>
      {canEdit && <div aria-live="polite">
        {moving ? (
          <p className="flex flex-wrap items-center gap-3 text-sm font-semibold">
            {moving.name}: pick where to move them.
            <button type="button" className={smallSecondaryButtonClass} onClick={() => setPicked(null)}>
              Cancel
            </button>
          </p>
        ) : (
          <p className="text-sm text-slate-600">Drag a student to another group, or pick a name and then where it goes.</p>
        )}
      </div>}
      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
        {groups.map((g, i) => (
          <section key={g.id ?? `new-${i}`} aria-label={g.name} className={`flex flex-col rounded-lg border bg-gray p-3 ${over === i ? "border-navy ring-2 ring-navy" : "border-itemline"}`} {...drop(i)}>
            <div className="flex items-center gap-2">
              {canEdit ? <GroupName key={g.name} name={g.name} n={i + 1} onSave={(name) => rename(i, name)} /> : <h3 className="min-w-0 flex-1 text-base font-bold [overflow-wrap:anywhere]">{g.name}</h3>}
              <span className="shrink-0 text-sm text-slate-600">{count(g.students.length)}</span>
            </div>
            <div className="mt-2 space-y-1.5">{g.students.map(student)}</div>
            {moving && !g.students.includes(moving.id) && (
              <button type="button" className={`${smallPrimaryButtonClass} mt-2 w-full`} onClick={() => put(moving.id, i)}>
                Move {firstNameOf(moving.name)} here
              </button>
            )}
            {max !== null && g.students.length > max && <p className="mt-2 text-sm font-medium text-amber-800">More than {max}</p>}
            {canEdit && g.students.length === 0 && !moving && (
              <button type="button" className={`${smallSecondaryButtonClass} w-full`} disabled={busy} onClick={() => remove(i)}>
                Remove this group
              </button>
            )}
          </section>
        ))}
        {(left.length > 0 || (moving && at(moving.id) >= 0)) && (
          <section aria-label="Not in a group" className={`rounded-lg border border-dashed p-3 ${over === -1 ? "border-navy ring-2 ring-navy" : "border-box"}`} {...drop(-1)}>
            <h3 className="font-bold">Not in a group ({left.length})</h3>
            <div className="mt-2 space-y-1.5">{left.map((k) => student(k.id))}</div>
            {moving && at(moving.id) >= 0 && (
              <button type="button" className={`${smallSecondaryButtonClass} mt-2 w-full`} onClick={() => put(moving.id, -1)}>
                Take out of the groups
              </button>
            )}
          </section>
        )}
      </div>
    </>
  );
}

/** A group's name, typed in place: saved on Enter or when you leave the box. */
function GroupName({ name, n, onSave }: { name: string; n: number; onSave: (name: string) => void }) {
  const [text, setText] = useState(name);
  const save = () => {
    const next = text.trim();
    if (!next) return setText(name);
    if (next !== name) onSave(next);
  };
  return (
    <input
      className="min-h-8 w-0 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-base font-bold hover:border-box hover:bg-white focus:border-box focus:bg-white"
      value={text}
      maxLength={80}
      aria-label={`Name of group ${n}`}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setText(name);
      }}
    />
  );
}

function ListOf({ set, kids, busy, canEdit, change, give }: { set: GroupSet; kids: Kid[]; busy: boolean; canEdit: boolean; change: (ids: string[], on: boolean) => void; give: () => void }) {
  const off = new Set(set.left);
  const on = kids.filter((k) => !off.has(k.id));
  return (
    <>
      {on.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {on.map((k) => (
            <li key={k.id} className={`inline-flex min-h-9 items-center gap-1 rounded-lg border border-box bg-white pl-3 text-sm font-medium ${canEdit ? "" : "pr-3"}`}>
              {k.name}
              {canEdit && (
                <button type="button" className="icon-button" disabled={busy} aria-label={`Take ${k.name} off the list`} onClick={() => change([k.id], false)}>
                  <CloseIcon className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">Nobody is on this list in this period yet.</p>
      )}
      {canEdit && <div className="flex flex-wrap items-center gap-3">
        {off.size > 0 && (
          <select className="box-input px-2" aria-label="Add a student" value="" disabled={busy} onChange={(e) => e.target.value && change([e.target.value], true)}>
            <option value="">Add a student…</option>
            {kids
              .filter((k) => off.has(k.id))
              .map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
          </select>
        )}
        {on.length > 0 && (
          <button type="button" className={primaryButtonClass} onClick={give}>
            {on.length === 1 ? `Give ${firstNameOf(on[0].name)} some work` : `Give these ${on.length} some work`}
          </button>
        )}
      </div>}
    </>
  );
}
