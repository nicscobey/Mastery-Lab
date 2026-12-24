"use client";

import { useEffect, useId, useState } from "react";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { CloseIcon, PopUp } from "@/app/ui/pop-up";
import { RadioRow } from "@/app/ui/radio-row";
import type { Group, GroupSet } from "@/lib/groups";
import { getMixFacts, keepApart, type MixFacts } from "@/lib/groups-actions";
import { groupSizes, MAX_IN_GROUP, MIN_IN_GROUP, mixGroups, nextGroupName, sizesInWords, type MixBy, type MixHow } from "@/lib/mix-groups";
import { students as count, type Kid } from "@/lib/who";

// "Mix them up" (docs/some-students-design.md §4): how many, who goes
// together, and who stays apart. What it makes is shown first; nothing
// changes for students until the teacher saves it.

const NO_ANSWER = "Couldn't reach STEMwise. Check your connection, then try again.";

export function MixUp({
  courseId,
  classId,
  set,
  students,
  apart,
  onClose,
  onMade,
}: {
  courseId: string;
  classId: string;
  set: GroupSet;
  students: Kid[];
  apart: [string, string][];
  onClose: () => void;
  onMade: (groups: Group[]) => void;
}) {
  const id = useId();
  const [by, setBy] = useState<MixBy>("size");
  const [n, setN] = useState(4);
  const [how, setHow] = useState<MixHow>("mixed");
  const [from, setFrom] = useState<string | null>(null);
  const [facts, setFacts] = useState<MixFacts | null>(null);
  const [fresh, setFresh] = useState(true);
  const [adding, setAdding] = useState(false);
  const [pair, setPair] = useState<[string, string]>(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let here = true;
    getMixFacts(courseId, set.id, classId, from).then(
      (f) => {
        if (!here) return;
        if ("error" in f) setError(f.error);
        else setFacts(f);
      },
      () => here && setError(NO_ANSWER),
    );
    return () => {
      here = false;
    };
  }, [courseId, set.id, classId, from]);

  const sizes = groupSizes(students.length, by, n);
  const nameOf = (x: string) => students.find((k) => k.id === x)?.name ?? "";
  const unknown = facts && how !== "any" ? students.filter((k) => facts.levels[k.id] === undefined).length : 0;

  async function change(a: string, b: string, on: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await keepApart(courseId, a, b, on);
      if (r.error) return setError(r.error);
      setAdding(false);
      setPair(["", ""]);
    } catch {
      setError(NO_ANSWER);
    } finally {
      setBusy(false);
    }
  }

  function make() {
    if (!facts) return;
    const now = set.groups.flatMap((g) => g.students.flatMap((a, i) => g.students.slice(i + 1).map((b): [string, string, number] => [a, b, 1])));
    const made = mixGroups(
      students.map((k) => ({ id: k.id, level: facts.levels[k.id] ?? null })),
      { by, n, how, apart, past: fresh ? [...now, ...facts.past] : [] },
    );
    const names = set.groups.map((g) => g.name);
    onMade(
      made.map((ids, i) => {
        const inOrder = students.filter((k) => ids.includes(k.id)).map((k) => k.id);
        const old = set.groups[i];
        if (old) return { ...old, students: inOrder };
        const name = nextGroupName(set.name, set.kind, names);
        names.push(name);
        return { id: null, name, students: inOrder };
      }),
    );
  }

  return (
    <PopUp
      title={`Mix up ${set.name}`}
      size="form"
      testId="mix-up"
      onClose={onClose}
      strip={
        <>
          <p className="mr-auto text-sm text-slate-600">{set.studentsSee ? "You can move anyone before students see it." : "You can move anyone before you save it."}</p>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButtonClass} disabled={!facts || busy} aria-busy={!facts && !error} onClick={make}>
            Make {sizes.length} {sizes.length === 1 ? "group" : "groups"}
          </button>
        </>
      }
    >
      <div className="text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="segments" role="group" aria-label="Group by">
            <button type="button" className="segment" aria-pressed={by === "size"} onClick={() => setBy("size")}>
              Students in each
            </button>
            <button type="button" className="segment" aria-pressed={by === "count"} onClick={() => setBy("count")}>
              Number of groups
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" className="icon-button border border-box text-lg font-bold" aria-label="Fewer" disabled={n <= MIN_IN_GROUP} onClick={() => setN(n - 1)}>
              −
            </button>
            <span className="min-w-8 text-center text-lg font-bold tabular-nums">{n}</span>
            <button type="button" className="icon-button border border-box text-lg font-bold" aria-label="More" disabled={n >= (by === "size" ? MAX_IN_GROUP : Math.max(MAX_IN_GROUP, Math.floor(students.length / 2)))} onClick={() => setN(n + 1)}>
              +
            </button>
            <span className="ml-1">{by === "size" ? "students in each" : "groups"}</span>
          </div>
        </div>
        <p className="mt-2 text-slate-600" aria-live="polite">
          {count(students.length)} make {sizesInWords(sizes)}.
        </p>
        <div role="radiogroup" aria-labelledby={`${id}-who`}>
          <p id={`${id}-who`} className="mt-5 font-semibold">
            Who goes together
          </p>
          <div className="mt-2 space-y-3">
            <RadioRow name={`${id}-how`} checked={how === "mixed"} onChange={() => setHow("mixed")} title="Mixed levels">
              Some who are proficient and some who aren’t yet in every group.
            </RadioRow>
            <RadioRow name={`${id}-how`} checked={how === "similar"} onChange={() => setHow("similar")} title="Similar levels">
              Good for giving each group different work.
            </RadioRow>
            <RadioRow name={`${id}-how`} checked={how === "any"} onChange={() => setHow("any")} title="Any order" />
          </div>
        </div>
        {how !== "any" && (
          <div className="mt-4">
            <label className="block font-semibold" htmlFor={`${id}-from`}>
              Levels from
            </label>
            <select
              id={`${id}-from`}
              className="box-input mt-1.5 max-w-full px-2"
              value={from ?? facts?.choices[0]?.id ?? ""}
              disabled={!facts}
              onChange={(e) => {
                setFacts(facts && { ...facts, levels: {} });
                setFrom(e.target.value);
              }}
            >
              {(facts?.choices ?? [{ id: "", label: "Loading…" }]).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            {unknown > 0 && unknown < students.length && <p className="mt-1.5 text-slate-600">{count(unknown)} with nothing there yet count as in the middle.</p>}
          </div>
        )}
        <div className="mt-5 space-y-3 border-t border-itemline pt-4">
          <p className="font-semibold">Keep apart</p>
          <div className="flex flex-wrap items-center gap-2">
            {apart.map(([a, b]) => (
              <span key={`${a}${b}`} className="inline-flex items-center gap-1 rounded-lg border border-box bg-white pl-3 font-medium">
                {nameOf(a)} and {nameOf(b)}
                <button type="button" className="icon-button" disabled={busy} aria-label={`Remove ${nameOf(a)} and ${nameOf(b)}`} onClick={() => void change(a, b, false)}>
                  <CloseIcon className="size-4" />
                </button>
              </span>
            ))}
            {!adding && (
              <button type="button" className={smallSecondaryButtonClass} onClick={() => setAdding(true)}>
                + Add a pair
              </button>
            )}
          </div>
          {adding && (
            <div className="flex flex-wrap items-center gap-2">
              {([0, 1] as const).map((i) => (
                <select key={i} className="box-input px-2" aria-label={i === 0 ? "First student" : "Second student"} value={pair[i]} onChange={(e) => setPair(i === 0 ? [e.target.value, pair[1]] : [pair[0], e.target.value])}>
                  <option value="">Pick a student…</option>
                  {students
                    .filter((k) => k.id !== pair[1 - i])
                    .map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                </select>
              ))}
              <button type="button" className={smallSecondaryButtonClass} disabled={busy || !pair[0] || !pair[1]} onClick={() => void change(pair[0], pair[1], true)}>
                Keep them apart
              </button>
              <button type="button" className={smallSecondaryButtonClass} onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
          )}
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
            <span>
              <span className="block font-medium text-slate-900">New partners when possible</span>
              <span className="block text-slate-600">Avoids people who sat together last time.</span>
            </span>
          </label>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}
