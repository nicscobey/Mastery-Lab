import { seedFamily, type Family } from "./family-seed";
import { localSupabase } from "./local-supabase.mjs";
import { withTriggersOff } from "./triggers-off.mjs";

// The class Overview's own class (docs/class-overview-design.md): the family
// tests' teacher, student (Period 2, Day A) and linked parent, plus Period 3
// (Day B) and a current unit with two skills, a quiz on each period's own day,
// a lab, graded work, one thing missing, ungraded practice, a link, a pinned
// study guide and a shown syllabus. Local database only.

export type ClassOverview = Family & {
  courseId: string;
  unitId: string;
  period2: string;
  period3: string;
  /** School days, as the class meets: Period 2 on the first, Period 3 on the second. */
  dayA: string;
  dayB: string;
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** The next weekdays, starting tomorrow. */
function weekdays(count: number): string[] {
  const out: string[] = [];
  for (const d = new Date(Date.now() + 86_400_000); out.length < count; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() % 6 !== 0) out.push(ymd(d));
  }
  return out;
}

export async function seedClassOverview(label: string): Promise<ClassOverview> {
  const family = await seedFamily(label, true);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createObjective, createPublishedReview } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open(`e2e-overview-${label}`);
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [family.teacherEmail]);
    const [{ id: courseId }] = await s.owner("select id from public.courses where teacher_id = $1", [t]);
    const [{ id: period2 }] = await s.owner("select id from public.classes where course_id = $1", [courseId]);
    const one = async (sql: string, params: unknown[] = []) => (await s.as(t, sql, params))[0];
    const make = async (sql: string, params: unknown[] = []): Promise<string> => (await one(sql, params)).id;
    // Only an admin adds a period.
    const [{ id: period3 }] = await s.owner(
      `insert into public.classes (teacher_id, course_id, name, section, school_year)
       select c.teacher_id, c.course_id, c.name, 'Period 3', c.school_year from public.classes c where c.id = $1 returning id`,
      [period2],
    );

    // School days alternate between Day A (Period 2) and Day B (Period 3).
    const days = weekdays(24);
    const calendar = await make("select public.save_school_calendar('2026-27', 'google', 'c_school@group.calendar.google.com', 'America/Los_Angeles') as id");
    await one("select public.sync_school_calendar($1, $2::jsonb, 'America/Los_Angeles')", [calendar, JSON.stringify(days.map((date, i) => ({ date, title: i % 2 ? "Day B" : "Day A" })))]);
    for (const [title, period, id] of [["Day A", "Period 2", period2], ["Day B", "Period 3", period3]]) {
      const type = await make("select id from public.day_types where school_calendar_id = $1 and title = $2", [calendar, title]);
      await one("select public.save_day_type_times($1, $2::jsonb)", [type, JSON.stringify([{ period, starts_at: "09:05", ends_at: "09:55" }])]);
      await one("select public.link_school_period($1, $2)", [id, await make("select id from public.school_periods where school_calendar_id = $1 and name = $2", [calendar, period])]);
    }

    const unitId = await make("select public.create_unit($1, 'Unit 4: Moles') as id", [courseId]);
    await one("select public.set_current_unit($1, $2)", [courseId, unitId]);
    await s.owner("update public.units set overview_html = '<p>We count atoms by weighing them.</p>' where id = $1", [unitId]);
    const counting = await make("select id from public.learning_objectives where course_id = $1", [courseId]);
    const massId = (await createObjective(s, t, 10, "Molar mass", courseId)).objectiveId;
    await s.owner("update public.learning_objectives set unit_id = $1, position = 1 where id = $2", [unitId, counting]);
    await s.owner("update public.learning_objectives set unit_id = $1, position = 2 where id = $2", [unitId, massId]);
    await s.owner("update public.activities set unit_id = $1, position = 1 where course_id = $2 and kind = 'practice'", [unitId, courseId]);

    const practice = async (title: string, mode: "graded" | "formative", position: number) => {
      const review = await createPublishedReview(s, t, [massId], title, courseId);
      await s.owner("update public.activities set unit_id = $1, position = $2 where review_id = $3", [unitId, position, review]);
      return make("select public.create_assignment($1, $2, $3, now() - interval '1 hour', now() + interval '9 days', 10) as id", [review, period2, mode]);
    };
    const missing = await practice("Moles warm-up", "graded", 2);
    await practice("Learning check 4.1", "formative", 3);

    const quiz = await make("select public.new_assessment($1, $2) as id", [courseId, unitId]);
    const lab = await make("select public.add_lab_activity($1, $2, 'titration') as id", [courseId, unitId]);
    await one("select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '12 days', true)", [lab, period2]);
    // The app refuses a quiz with no questions, and a due date in the past.
    await withTriggersOff(s, ["assessments", "assessment_assignments", "assignments"], async () => {
      await s.query("update public.assessments set title = 'Molar mass quiz', kind = 'quiz', status = 'published' where id = $1", [quiz]);
      // Students see a quiz from a week before it opens: the fifth school day ahead can be further than that.
      for (const [period, on] of [[period2, days[2]], [period3, days[3]]]) {
        await s.query(
          `insert into public.assessment_assignments (teacher_id, assessment_id, class_id, opens_at, closes_at, graded, calculator)
           values ($1, $2, $3, ($4 || ' 09:05')::timestamp at time zone 'America/Los_Angeles', ($4 || ' 09:55')::timestamp at time zone 'America/Los_Angeles', false, 'off')`,
          [t, quiz, period, on],
        );
      }
      await s.query("update public.assignments set opens_at = now() - interval '5 days', due_at = now() - interval '2 days', original_due_at = now() - interval '2 days' where id = $1", [missing]);
    });

    const link = await make("select public.new_unit_link($1, $2, null, 'Mole concept video', 'https://example.com/moles') as id", [courseId, unitId]);
    await s.owner("update public.unit_notes set visible = true where id = $1", [link]);
    const guide = await make("select public.new_resource($1, $2, null, 'Unit 4 study guide') as id", [courseId, unitId]);
    await s.owner("update public.resources set body_html = '<p>Know your molar masses.</p>' where id = $1", [guide]);
    await one("select public.set_resource_visible($1, true)", [guide]);
    await one("select public.set_resource_pinned($1, true)", [guide]);
    await one("select public.save_syllabus($1, '<p>Bring a calculator every day.</p>', 'Bring a calculator every day.')", [courseId]);
    await one("select public.set_syllabus_options($1, true, null, null, null)", [courseId]);
    return { ...family, courseId, unitId, period2, period3, dayA: days[0], dayB: days[1] };
  } finally {
    await s.close();
  }
}
