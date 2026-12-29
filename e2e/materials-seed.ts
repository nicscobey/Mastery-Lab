import { randomUUID } from "node:crypto";
import { CHECKS } from "../lib/library/checks";
import { LESSON_NOTES } from "../lib/library/lesson-notes";
import { PRACTICE } from "../lib/library/practice";
import { TESTS } from "../lib/library/tests";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// A class for the Materials and Find tests (docs/materials-design.md): one of
// each kind of thing, some in no unit, hidden, not finished, scheduled or
// archived; a helper; a second class; and an earlier year's, closed. Local database only.

export type MaterialsClass = { teacherEmail: string; helperEmail: string; courseId: string; courseName: string; otherName: string; otherId: string; studentName: string; /** The same class two years ago, closed. */ closedId: string; units: string[] };

/** The library's notes, practice, checks and tests with made-up questions: the real ones come with their answers, so they aren't in this repository. */
async function seedLibraryPractice(s: { owner: (sql: string, params: unknown[]) => Promise<unknown> }) {
  const table = '<p>2 A + B → 3 C</p><table><tbody><tr><th></th><th><p>A</p></th><th><p>C</p></th></tr><tr><th><p>Change</p></th><td><p><span data-blank="1"></span></p></td><td><p><span data-blank="2"></span></p></td></tr></tbody></table>';
  for (const p of PRACTICE) {
    const skills = p.skills.map((k) => ({
      title: k.title,
      description: k.about,
      questions: Array.from({ length: k.questions }, (_, i) =>
        k.title === "Fill in a BCA table"
          ? { type: "blanks", prompt: `Table ${i + 1}\n[blank 1] | [blank 2]`, prompt_html: `<p>Table ${i + 1}</p>${table}`, blanks: [{ kind: "typed", answers: ["−4.0"] }, { kind: "typed", answers: ["+6.0"] }], note: "Use the coefficients." }
          : { type: "choice", prompt: `${k.title}: question ${i + 1}`, choices: ["the right one", "a wrong one", "another"], correct: 1, note: "Because it is." },
      ),
    }));
    await s.owner("insert into private.library_practice (id, content) values ($1, $2) on conflict (id) do nothing", [p.id, JSON.stringify({ title: p.name, skills })]);
  }
  for (const n of LESSON_NOTES) {
    const slides = Array.from({ length: n.slides }, (_, i) => ({
      kind: i === 1 ? "question" : "notes",
      section: i < 3 ? "First part" : "Second part",
      title: `${n.name}, slide ${i + 1}`,
      body_html: `<p>Slide ${i + 1} has a <span data-fill>hidden word</span>.</p>`,
      blank_html: `<p>Slide ${i + 1} has a <span data-fill="11"></span>.</p>`,
      answer_html: i === 1 ? "<p>Because it is.</p>" : "",
      on_handout: true,
      teaching: `Say this on slide ${i + 1}`,
    }));
    await s.owner("insert into private.library_notes (id, content) values ($1, $2) on conflict (id) do nothing", [n.id, JSON.stringify({ title: n.name, slides })]);
  }
  for (const c of CHECKS) {
    const questions = [
      { type: "blanks", prompt: "The table\n[blank 1] | [blank 2]", prompt_html: `<p>The table</p>${table}`, blanks: [{ kind: "typed", answers: ["−4.0"] }, { kind: "typed", answers: ["+6.0"] }], note: "Use the coefficients." },
      ...Array.from({ length: c.questions - 1 }, (_, i) => ({ type: "choice", prompt: `${c.name}, question ${i + 2}`, choices: ["the right one", "a wrong one", "another"], correct: 1, note: "Because it is." })),
    ];
    await s.owner("insert into private.library_checks (id, content) values ($1, $2) on conflict (id) do nothing", [c.id, JSON.stringify({ title: c.name, minutes: c.minutes, questions })]);
  }
  for (const t of TESTS) {
    const skills = t.skills.map((k) => ({
      title: k.title,
      draw: k.draw,
      example: `Like ${k.title.toLowerCase()}?`,
      questions: Array.from({ length: k.of }, (_, i) =>
        i % 3 === 2
          ? { key: `q${i + 1}`, type: "blanks", prompt: `${k.title}, held back ${i + 1}\n[blank 1] | [blank 2]`, prompt_html: `<p>${k.title}, held back ${i + 1}</p>${table}`, blanks: [{ kind: "typed", answers: ["−4.0"] }, { kind: "typed", answers: ["+6.0"] }], note: "Use the coefficients." }
          : { key: `q${i + 1}`, type: "choice", prompt: `${k.title}, held back ${i + 1}`, choices: ["the right one", "a wrong one", "another"], correct: 1, note: "Because it is." },
      ),
    }));
    await s.owner("insert into private.library_tests (id, content) values ($1, $2) on conflict (id) do nothing", [t.id, JSON.stringify({ title: `${t.name.replace("Test: ", "")} test`, minutes: t.minutes, skills })]);
  }
}

export async function seedMaterialsClass(label: string): Promise<MaterialsClass> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open(`e2e-materials-${randomUUID().slice(0, 8)}`);
  const tag = randomUUID().slice(0, 5);
  try {
    await seedLibraryPractice(s);
    const admin = await createAdmin(s);
    const person = async (first: string, name: string, isTeacher: boolean) => {
      const email = `${first}-${label}-${tag}@stemwise.test`;
      const [{ id }] = await s.owner(
        `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                                 created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
         values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1, extensions.crypt($2, extensions.gen_salt('bf')), now(),
                 '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '') returning id`,
        [email, seed.password],
      );
      await s.owner(
        `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
         values (gen_random_uuid(), $1::uuid, $3::text, jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true), 'email', now(), now(), now())`,
        [id, email, String(id)],
      );
      if (isTeacher) {
        const [{ code }] = await s.as(admin, "select public.create_teacher_invite($1) as code", [email]);
        await s.as(id, "select public.redeem_teacher_invite($1)", [code]);
        await s.as(id, "select public.complete_tutorial('teacher_home')");
      }
      await s.owner("update public.profiles set display_name = $2 where id = $1", [id, name]);
      return { id: id as string, email };
    };
    const teacher = await person("rivera", "Ms. Rivera", true);
    const helper = await person("chen", "Ms. Chen", true);
    const student = await person("avery", "Avery Quinn", false);
    const t = teacher.id;
    const call = async (sql: string, params: unknown[] = []) => (await s.as(t, `select public.${sql} as v`, params))[0].v as string;
    const courseName = `Honors Chemistry ${tag}`;
    const otherName = `Physics ${tag}`;
    const course = await createCourse(s, t, courseName, ["Period 2", "Period 3"]);
    const other = await createCourse(s, t, otherName, ["Period 1"]);
    const id = course.courseId as string;
    const [p2, p3] = course.periods;
    await s.as(student.id, "select public.join_class($1)", [p2.code]);
    const units = ["Unit 3: Bonding", "Unit 4: Chemical Composition", "Unit 5: Chemical Reactions"];
    const [u3, u4, u5] = [await call("create_unit($1, $2)", [id, units[0]]), await call("create_unit($1, $2)", [id, units[1]]), await call("create_unit($1, $2)", [id, units[2]])];
    await call("set_current_unit($1, $2)", [id, u4]);

    const skill = async (title: string, unit: string | null, active: number, courseId = id) => {
      const k = await createObjective(s, t, active, title, courseId as never);
      await s.as(t, "select public.move_skill($1, $2, $3, null)", [k.objectiveId, courseId, unit]);
      return k.objectiveId as string;
    };
    const molar = await skill("Molar mass", u4, 11);
    await skill("Empirical formulas", u4, 6);
    const place = async (column: string, ref: string, unit: string | null) =>
      s.as(t, `select public.move_activity((select id from public.activities where ${column} = $1), $2, null)`, [ref, unit]);

    const practice = await createPublishedReview(s, t, [molar], "Mole conversions practice", id as never);
    await place("review_id", practice, u4);
    for (const p of [p2, p3]) await createAssignment(s, t, { reviewId: practice, classId: p.id, questionsPerAttempt: 5 });
    await call("create_test($1, $2, 'Percent composition quiz', 'quiz')", [id, u4]);
    const essay = async (title: string, unit: string | null, prompt: string) => {
      const test = await call("create_test($1, $2, $3, 'test')", [id, unit, title]);
      const q = await call("create_test_spec_question($1, null, 'written', $2, $3::jsonb, null, 5)", [test, prompt, JSON.stringify({ min: null, max: null, spell: true, looking: null })]);
      await call("set_test_items($1, $2::jsonb)", [test, JSON.stringify([{ kind: "question", question_id: q, points: 5 }])]);
      return test;
    };
    await essay("Unit 5 quiz: Balancing", u5, "Balance the combustion of propane.");
    const old = await essay("Moles pretest", null, "How many atoms are in a mole?");
    await call("set_test_archived($1, true)", [old]);

    const handIn = async (title: string, unit: string | null, instructions: string) => {
      const h = await call("new_hand_in($1, $2, null, $3)", [id, unit, title]);
      await s.owner("update public.hand_ins set instructions = $2, instructions_html = $3 where id = $1", [h, instructions, `<p>${instructions}</p>`]);
      return h;
    };
    const work = await handIn("Molar mass hand-in", u4, "Show every step when you use the periodic table to find each molar mass.");
    await call("assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '5 days')", [work, p2.id]);
    const report = await handIn("Hydrate lab report", u4, "Attach your graph.");
    for (const p of [p2, p3]) await call("assign_hand_in($1, $2, now() + interval '3 days', now() + interval '9 days')", [report, p.id]);
    const hiddenUnit = await handIn("Reactions packet", u5, "Pages 1 to 4.");
    for (const p of [p2, p3]) await call("assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '20 days')", [hiddenUnit, p.id]);
    await call("set_unit_visibility($1, true, null)", [u5]);

    await call("new_video($1, $2, null, 'file', 'https://videos.example.org/clip.mp4', null, 'What a mole looks like', null, 300, null, null)", [id, u4]);
    await call("add_lab_activity($1, null, 'titration')", [id]);
    await call("new_resource($1, null, null, 'Stoichiometry review game')", [id]);
    await call("new_unit_link($1, null, null, 'Periodic table online', 'https://ptable.example.org')", [id]);
    await call("new_unit_link($1, $2, null, 'Bonding simulation', 'https://phet.example.org')", [id, u3]);
    await call("create_rubric($1, $2::jsonb)", [
      id,
      JSON.stringify({ name: "Lab report rubric", scoring: "points", order: "high", range: false, rows: [{ title: "Graph", desc: "Axes are labeled", kind: "points", points: 4, levels: [] }] }),
    ]);
    await call("save_class_post(null, 'Lab safety reminder', '<p>Wear closed shoes.</p>', $1::uuid[], 'draft', null, '7')", [[p2.id, p3.id]]);

    const forces = await skill("Molar forces", null, 10, other.courseId as string);
    await createPublishedReview(s, t, [forces], "Molar forces practice", other.courseId as never);
    // Not last year: the school years test (95) closes and reopens that whole year.
    const last = await createCourse(s, t, courseName, ["Period 2"], "2024-25");
    const sand = await skill("Density of sand", null, 10, last.courseId as string);
    await createPublishedReview(s, t, [sand], "Density of sand practice", last.courseId as never);
    await s.owner("select private.close_course($1)", [last.courseId]);
    await call("add_class_teacher($1, $2, 'helper', null, null, true)", [id, helper.id]);
    // Changed at different times, so "Last changed" has an order: the quiz last.
    await s.owner("update public.activities set changed_at = now() - interval '2 days' where course_id = $1 and assessment_id is distinct from (select id from public.assessments where title = 'Unit 5 quiz: Balancing' and id in (select assessment_id from public.activities where course_id = $1))", [id]);
    return { teacherEmail: teacher.email, helperEmail: helper.email, courseId: id, courseName, otherName, otherId: other.courseId as string, studentName: "Avery Quinn", closedId: last.courseId as string, units };
  } finally {
    await s.close();
  }
}
