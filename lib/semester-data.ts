import { io } from "next/cache";
import { guessDates, toTerm, toTerms, type Guess, type Term, type TermEvent, type Terms } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

export type AdminTerms = {
  schoolYear: string;
  /** The school's dates in use; null: one grade for the year. */
  dates: Terms | null;
  /** What the school calendar says, or an even split; null with nothing to go on. */
  guess: Guess | null;
  /** Classes (by id) with their own dates. */
  own: Record<string, Terms>;
  /** Classes that run for one semester, which the dates don't split. */
  oneSemester: string[];
};

/** The Admin page's Semesters section. The database refuses anyone who isn't an admin. */
export async function getAdminTerms(): Promise<AdminTerms> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_terms");
  if (error || !data) throw new Error("Could not load the school's semesters.");
  const raw = data as { school_year: string; dates: unknown; own: Record<string, unknown>; one_semester: string[]; events: TermEvent[]; days: string[] };
  return {
    schoolYear: raw.school_year,
    dates: toTerms(raw.dates),
    guess: guessDates(raw.events, raw.days),
    own: Object.fromEntries(Object.entries(raw.own).flatMap(([id, t]) => {
      const terms = toTerms(t);
      return terms ? [[id, terms]] : [];
    })),
    oneSemester: raw.one_semester,
  };
}

export type ItemSemester = {
  /** The teacher's choice; null: by its date. */
  countsIn: Term | null;
  /** By date, in its open periods: usually one; none before it's assigned. */
  byDate: Term[];
  hasDue: boolean;
  /** The closed semester it counted in; it stays there. */
  closed: Term | null;
};

/** Where an item counts, for its own page; null when the class has no semesters. Call after requireTeacher(). */
export async function getItemSemester(activityId: string): Promise<ItemSemester | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("item_term_view", { p_activity_id: activityId });
  if (error) throw new Error("Could not load this item's semester.");
  if (!data) return null;
  const raw = data as { counts_in: unknown; by_date: unknown[]; has_due: boolean; closed: unknown };
  return { countsIn: toTerm(raw.counts_in), byDate: raw.by_date.map((t) => toTerm(t) ?? 1).sort(), hasDue: raw.has_due, closed: toTerm(raw.closed) };
}
