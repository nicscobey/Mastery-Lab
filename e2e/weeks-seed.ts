import { seedChoicesClass, type ChoicesClass } from "./choices-seed";
import { localSupabase } from "./local-supabase.mjs";

/**
 * The choices class with units laid out in weeks: Atoms (closed), Moles (current: an overview line, three weeks with
 * dates, notes, links, the practice and the quiz, one hidden row), and a long-named unit with no headings. Local database only.
 */
export async function seedWeeksClass(label: string): Promise<ChoicesClass> {
  const k = await seedChoicesClass(label);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-weeks-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ t }] = await s.owner("select id as t from auth.users where email = $1", [k.teacherEmail]);
    const id = async (sql: string, params: unknown[]): Promise<string> => (await s.as(t, `${sql} as id`, params))[0].id;
    const unit = async (title: string) => {
      const u = await id("select public.create_unit($1, $2)", [k.courseId, title]);
      await s.as(t, "select public.set_unit_visibility($1, false, null)", [u]);
      return u;
    };
    const note = async (u: string, kind: "heading" | "text", words: string, from: string | null = null, to: string | null = null) => {
      const n = await id("select public.new_unit_note($1, $2, null, $3, $4, $5, $6, $7, $8)", [
        k.courseId, u, kind, kind === "heading" ? words : null, kind === "text" ? `<p>${words}</p>` : null, kind === "text" ? words : null, from, to,
      ]);
      await s.as(t, "select public.set_unit_note_visible($1, true)", [n]);
    };
    const link = async (u: string, title: string, shown = true) => {
      const n = await id("select public.new_unit_link($1, $2, null, $3, $4)", [k.courseId, u, title, "https://example.com/"]);
      if (shown) await s.as(t, "select public.set_unit_note_visible($1, true)", [n]);
    };
    const move = async (kind: string, u: string) => {
      const [a] = await s.owner("select id from public.activities where course_id = $1 and kind = $2", [k.courseId, kind]);
      await s.as(t, "select public.move_activity($1, $2, null)", [a.id, u]);
    };
    const atoms = await unit("Unit 1: Atoms");
    await link(atoms, "Build an atom");
    const moles = await unit("Unit 2: Moles");
    await note(moles, "heading", "Week 1: The mole", "2026-11-30", "2026-12-04");
    await note(moles, "text", "Bring a calculator every day.");
    await link(moles, "What is a mole?");
    await move("practice", moles);
    await note(moles, "heading", "Week 2: Molar mass", "2026-12-07", "2026-12-11");
    await link(moles, "Periodic table with atomic masses");
    await move("test", moles);
    await note(moles, "heading", "Week 3: Formulas", "2026-12-14", "2026-12-18");
    await link(moles, "Percent composition");
    await link(moles, "Answers for the worksheet", false);
    await s.as(t, "select public.set_current_unit($1, $2)", [k.courseId, moles]);
    const gases = await unit("Unit 3: Gases, pressure, temperature and why a balloon left in a hot car gets bigger");
    await link(gases, "States of matter");
    return k;
  } finally {
    await s.close();
  }
}
