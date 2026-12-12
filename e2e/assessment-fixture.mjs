// Makes a draft assessment with questions in a class in the LOCAL database,
// as the class's teacher, for the assessment page browser tests (the
// question editor itself is tested in 15-test-builder). Puts it in a new unit.
// Options (JSON, optional): "rawInstructions" stores instructions as given,
// straight into the table (as if saved without the app's cleaning), and
// "assignClass" assigns it to that period, open now with no due time;
// "accessCode" and "codeLockAfter" set those settings first; "showAnswers"
// shows the right answers on results.
// "periods": [{ classId, opensMinutes, dueMinutes, lockMinutes, release }]
// assigns to each (minutes from now; dueMinutes null = no Due; lockMinutes:
// Grade locks, where it then closes), then "work": [{ period (index
// in "periods"), studentId, submit, right }] starts (and submits) attempts as
// those students (right: every answer right first); a period whose Due has passed is closed only after its work is
// in (its dates are set back afterwards). "attempts": { allowed, wait,
// counts, afterLock } sets the attempt settings before assigning (allowed
// null = unlimited; afterLock "practice" allows practice retakes).
// "backdateJoins": [classId, ...] moves those classes' enrollment events a
// day back (order kept), so students count for periods that closed before
// the seed ran.
// Prints {"unit", "test", "assignment", "assignments"}.
//   node e2e/assessment-fixture.mjs <courseId> <title> <questions> [options]
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [courseId, title, n, optionsJson] = process.argv.slice(2);
const options = optionsJson ? JSON.parse(optionsJson) : {};

const s = await Session.open('e2e-assessment-fixture');
try {
  const [{ teacher_id: teacher }] = await s.owner('select teacher_id from public.courses where id = $1', [courseId]);
  const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, `${title} unit`]);
  const [{ id: test }] = await s.as(teacher, 'select public.new_assessment($1, $2) as id', [courseId, unit]);
  await s.as(teacher, 'select public.save_assessment_settings($1, $2::jsonb)', [test, JSON.stringify({ title })]);
  for (let i = 1; i <= Number(n); i += 1) {
    await s.as(teacher, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [test, `Question ${i}`, ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3']]);
  }
  if (options.accessCode) await s.as(teacher, 'select public.set_assessment_access_code($1, $2)', [test, options.accessCode]);
  if (options.codeLockAfter) {
    await s.as(teacher, 'select public.save_assessment_settings($1, $2::jsonb)', [test, JSON.stringify({ code_lock_after: options.codeLockAfter })]);
  }
  if (options.showAnswers) {
    await s.as(teacher, 'select public.save_assessment_settings($1, $2::jsonb)', [test, JSON.stringify({ show_answers: true })]);
  }
  if (options.attempts) {
    const a = options.attempts;
    await s.as(teacher, 'select public.set_test_attempts($1, $2, $3)', [test, a.allowed === undefined ? 1 : a.allowed, a.wait ?? 'none']);
    if (a.counts) await s.as(teacher, 'select public.set_test_attempt_counts($1, $2)', [test, a.counts]);
  }
  if (options.rawInstructions) {
    await s.owner('update public.assessments set instructions_html = $2 where id = $1', [test, options.rawInstructions]);
  }
  let assignment = null;
  if (options.assignClass) {
    [{ id: assignment }] = await s.as(teacher, "select public.assign_assessment($1, $2, now() - interval '1 minute', null, null, 'closed', null, null) as id", [
      test,
      options.assignClass,
    ]);
  }
  for (const classId of options.backdateJoins ?? []) {
    await s.owner(
      `alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only;
       update public.class_enrollment_events set occurred_at = occurred_at - interval '1 day' where class_id = '${classId}';
       alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only;`,
    );
  }
  const assignments = [];
  for (const p of options.periods ?? []) {
    // Open now while the work goes in; the real dates are set after.
    const [{ id }] = await s.as(teacher, "select public.assign_assessment($1, $2, now() - interval '2 hours', null, null, 'closed', null, null, $3::jsonb) as id", [
      test,
      p.classId,
      JSON.stringify({ results_release: p.release ?? 'on_submit' }),
    ]);
    assignments.push(id);
  }
  for (const w of options.work ?? []) {
    const [{ r }] = await s.as(w.studentId, 'select public.start_assessment_attempt($1, $2) as r', [assignments[w.period], options.accessCode ?? null]);
    if (w.right) {
      for (const q of r.paper) {
        const [{ id: choice }] = await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [q.question_id]);
        await s.as(w.studentId, 'select public.save_assessment_answer($1, $2, $3, false)', [r.attempt_id, q.question_id, choice]);
      }
    }
    if (w.submit) await s.as(w.studentId, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
  }
  for (const [i, p] of (options.periods ?? []).entries()) {
    const at = (m) => (m === null || m === undefined ? null : new Date(Date.now() + m * 60_000).toISOString());
    await s.owner(
      `alter table public.assessment_assignments disable trigger user;
       update public.assessment_assignments set opens_at = $2, due_at = $3, grade_locks_at = $4, closes_at = coalesce($4, $3),
              after_lock = $5 where id = $1;
       alter table public.assessment_assignments enable trigger user;`.replace(/\$(\d)/g, (_, n) =>
        ['', `'${assignments[i]}'`, `'${at(p.opensMinutes ?? -60)}'`, at(p.dueMinutes) ? `'${at(p.dueMinutes)}'::timestamptz` : 'null::timestamptz',
         at(p.lockMinutes) ? `'${at(p.lockMinutes)}'::timestamptz` : 'null::timestamptz',
         options.attempts?.afterLock === 'practice' ? "'practice'" : "'closed'"][n]),
    );
  }
  process.stdout.write(JSON.stringify({ unit, test, assignment, assignments }));
} finally {
  await s.close();
}
