import { io } from "next/cache";
import { guessDates, guessQuarters, toOwnRules, toPlace, toRules, toTerm, toTerms, type Guess, type OwnRules, type Place, type SemesterRules, type Term, type TermEvent, type Terms } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

export type QuarterDates = { q1EndsOn: string; q3EndsOn: string; from: "use" | "calendar" | "estimate" };
/** How semesters work: the school's, and what classes have different; each with what's waiting to be applied. */
export type AdminRules = { settings: SemesterRules; draft: SemesterRules | null; classes: Record<string, { settings: OwnRules; draft: OwnRules | null }> };

export type AdminTerms = {
  schoolYear: string;
  /** The school's dates in use; null: one grade for the year. */
  dates: Terms | null;
  /** What the school calendar says, or an even split; null with nothing to go on. */
  guess: Guess | null;
  /** Classes (by id) with their own dates. */
  own: Record<string, Terms>;
  /** Where the quarters end, for the school's dates ("") and each class's own (its id): in use, or a guess. */
  quarters: Record<string, QuarterDates>;
  rules: AdminRules;
  /** Classes that run for one semester, which the dates don't split. */
  oneSemester: string[];
};

/** The Admin page's Semesters section. The database refuses anyone who isn't an admin. */
export async function getAdminTerms(schoolYear: string | null = null): Promise<AdminTerms> {
  await io();
  const supabase = await createClient();
  const [{ data, error }, rules] = await Promise.all([supabase.rpc("admin_terms", { p_school_year: schoolYear }), supabase.rpc("admin_semester_rules", { p_school_year: schoolYear })]);
  if (error || !data || rules.error || !rules.data) throw new Error("Could not load the school's semesters.");
  const raw = data as { school_year: string; dates: unknown; own: Record<string, unknown>; one_semester: string[]; events: TermEvent[]; days: string[] };
  const set = rules.data as { settings: unknown; draft: unknown; classes: Record<string, { settings: unknown; draft: unknown }> };
  const quarters = (t: unknown): QuarterDates | null => {
    const dates = toTerms(t);
    if (!dates) return null;
    const { q1_ends_on: q1, q3_ends_on: q3 } = t as { q1_ends_on: string | null; q3_ends_on: string | null };
    if (q1 && q3) return { q1EndsOn: q1, q3EndsOn: q3, from: "use" };
    const { found, ...guess } = guessQuarters(dates, raw.events, raw.days);
    return { ...guess, from: found ? "calendar" : "estimate" };
  };
  return {
    quarters: Object.fromEntries(Object.entries({ "": raw.dates, ...raw.own }).flatMap(([id, t]) => {
      const q = quarters(t);
      return q ? [[id, q]] : [];
    })),
    rules: {
      settings: toRules(set.settings),
      draft: set.draft ? toRules(set.draft) : null,
      classes: Object.fromEntries(Object.entries(set.classes).map(([id, c]) => [id, { settings: toOwnRules(c.settings), draft: c.draft ? toOwnRules(c.draft) : null }])),
    },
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
  countsIn: Place | null;
  /** What the teacher can pick: the semesters, or the quarters and any exams. */
  choices: Place[];
  /** By date, in its open periods: usually one; none before it's assigned. */
  byDate: Place[];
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
  const raw = data as { counts_in: unknown; counts_part: unknown; quarters: boolean; exam: boolean; by_date: unknown[]; has_due: boolean; closed: unknown };
  const choices: Place[] = raw.quarters ? [11, 12, ...(raw.exam ? [21 as const] : []), 13, 14, ...(raw.exam ? [22 as const] : [])] : [1, 2];
  // A pick from before the school had quarters: a semester, which stays in the list.
  const countsIn = (raw.quarters ? toPlace(raw.counts_part) : null) ?? toPlace(raw.counts_in);
  return { countsIn, choices: countsIn && !choices.includes(countsIn) ? [countsIn, ...choices] : choices, byDate: raw.by_date.map((t) => toPlace(t) ?? 1).sort((a, b) => a - b), hasDue: raw.has_due, closed: toTerm(raw.closed) };
}
