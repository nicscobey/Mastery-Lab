"use client";

import Link from "next/link";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { ChoiceList } from "@/app/ui/choice-list";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { sourceName, sourceSays, things, units as unitsText, type CopySource } from "@/lib/class-copy";
import { copyClass } from "@/lib/class-copy-actions";
import { classUnitsPath, courseImportPath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";

// "Copy in a past class" (docs/school-years-design.md §6): which class, all
// of it or some units, and what happens to the dates.

const SHOWN = 3;

export function CopyInForm({ course, sources, from, unit }: { course: { id: string; name: string; schoolYear: string; empty: boolean }; sources: CopySource[]; from: string | null; unit: string | null }) {
  const ready = useInBrowser();
  const asked = sources.find((s) => s.id === from);
  const [source, setSource] = useState(asked?.id ?? sources[0]?.id ?? null);
  // The one asked for is always among those shown.
  const [all, setAll] = useState(asked ? sources.indexOf(asked) >= SHOWN : false);
  const [what, setWhat] = useState<"all" | "some">(asked && unit && asked.units.some((u) => u.id === unit) ? "some" : "all");
  const [picked, setPicked] = useState<string[]>(unit ? [unit] : []);
  const [dates, setDates] = useState<"move" | "off">("move");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const chosen = sources.find((s) => s.id === source);
  if (!chosen) {
    return (
      <div className="empty-state mx-auto max-w-3xl px-5 py-6 text-sm">
        <p className="font-semibold text-slate-900">You don’t have another class with anything in it yet.</p>
        <p className="mt-1">You can bring in a course from Canvas, or start with a unit.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={courseImportPath(course.id)} className={smallSecondaryButtonClass}>
            Bring in a Canvas course
          </Link>
          <Link href={classUnitsPath(course.id)} className={smallSecondaryButtonClass}>
            Back to Units
          </Link>
        </div>
      </div>
    );
  }
  const units = chosen.units.filter((u) => picked.includes(u.id));
  const section = "space-y-3 px-4 py-4";
  const heading = "text-base font-bold text-navy";
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="copy-in">
      <div className="panel divide-y divide-slate-300 text-sm">
        <section className={section}>
          <h2 className={heading}>Which class?</h2>
          <ChoiceList
            label="Which class?"
            hideLabel
            value={source}
            onChange={(v) => {
              setSource(v);
              setPicked([]);
            }}
            choices={(all ? sources : sources.slice(0, SHOWN)).map((s) => ({ value: s.id, label: sourceName(s), says: sourceSays(s, course.name, s === sources[0]) }))}
          />
          {!all && sources.length > SHOWN && (
            <button type="button" className={smallSecondaryButtonClass} disabled={!ready} onClick={() => setAll(true)}>
              Show all {sources.length} of my classes
            </button>
          )}
        </section>
        <section className={section}>
          <h2 className={heading}>What do you want?</h2>
          <ChoiceList
            label="What do you want?"
            hideLabel
            value={what}
            onChange={setWhat}
            choices={[
              {
                value: "all" as const,
                label: "Everything",
                says: `${chosen.units.length > 0 ? `${chosen.units.length === 1 ? "Its unit" : chosen.units.length === 2 ? "Both units" : `All ${unitsText(chosen.units.length)}`}, ` : ""}questions, rubrics, categories and the syllabus. ${course.empty ? "Settings and weights come too. " : "Settings and weights stay as they are here. "}Class news comes as drafts.`,
              },
              ...(chosen.units.length > 0
                ? [
                    {
                      value: "some" as const,
                      label: "Only some units",
                      says: "With their work and questions. Settings stay as they are here.",
                      children: (
                        <ul className="space-y-2" data-testid="pick-units">
                          {chosen.units.map((u) => (
                            <li key={u.id}>
                              <label className="flex items-start gap-2">
                                <input type="checkbox" className="mt-0.5 size-4.5 accent-navy" checked={picked.includes(u.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, u.id] : p.filter((x) => x !== u.id)))} />
                                <span>
                                  {u.title} <span className="text-slate-600">· {things(u.items)}</span>
                                </span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </section>
        <section className={section}>
          <h2 className={heading}>Dates on the work</h2>
          <ChoiceList
            label="Dates on the work"
            hideLabel
            value={dates}
            onChange={setDates}
            choices={[
              { value: "move", label: `Move them to the same week of ${formatSchoolYear(course.schoolYear)}`, says: "A Friday stays a Friday. Check them after: days off may have moved." },
              { value: "off", label: "Take them off, and I’ll set them" },
            ]}
          />
        </section>
      </div>
      <p className="text-sm">Students and their scores stay in the old class, and the old class doesn’t change. Everything arrives hidden from students until you show it.</p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Link href={classUnitsPath(course.id)} className={secondaryButtonClass}>
          Cancel
        </Link>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={!ready || busy || (what === "some" && units.length === 0)}
          onClick={() =>
            start(async () => {
              const r = await copyClass(chosen.id, course.id, { units: what === "some" ? units.map((u) => u.id) : null, dates: dates === "move" });
              setError(r?.error ?? null);
            })
          }
        >
          {busy ? "Copying…" : what === "all" ? "Copy the whole class" : units.length === 0 ? "Pick at least one unit" : `Copy ${unitsText(units.length)}`}
        </button>
      </div>
    </div>
  );
}
