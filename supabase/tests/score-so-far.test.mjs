// The score so far (docs/review/score-so-far.md): while a teacher still has
// answers to grade, the student sees their points on the questions scored
// right away. Never a percent, never the points the teacher has given, never
// an answer, never in the class grade, and never when scores aren't shown.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let t;
let c;
let teacherName;
before(async () => {
  s = await Session.open('score-so-far');
  t = await createTeacher(s, await createAdmin(s));
  c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  [{ display_name: teacherName }] = await s.owner('select display_name from public.profiles where id = $1', [t]);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const WRITTEN = { min: null, max: null, spell: true, looking: 'Less dense' };

/** Questions 1 and 2 score themselves (3 and 5 points); 3 is written (4) and 4 is on paper (2). */
async function quiz({ release = 'on_submit', attempts = 1, counts = 'highest', hand = true, auto = true, graded = true, showAnswers = true, course = c } = {}) {
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [course.courseId]);
  const pick = async (prompt, points) => (await one(t, "select public.create_test_question($1, null, $2, array['right','wrong'], 1, null, $3) as id", [testId, prompt, points])).id;
  const byHand = async (type, prompt, spec, points) =>
    (await one(t, 'select public.create_test_spec_question($1, null, $2, $3, $4::jsonb, null, $5) as id', [testId, type, prompt, JSON.stringify(spec), points])).id;
  const q = { testId };
  if (auto) [q.a, q.b] = [await pick('A', 3), await pick('B', 5)];
  if (hand) [q.written, q.paper] = [await byHand('written', 'Why?', WRITTEN, 4), await byHand('paper', 'Draw it.', { how: 'paper', looking: 'x' }, 2)];
  await s.as(t, 'select public.publish_test($1)', [testId]);
  q.placed = (await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', $5, '{}', $3, $4) as id", [testId, course.periods[0].id, release, showAnswers, graded])).id;
  await s.owner('update public.assessment_assignments set attempts_allowed = $2, attempt_counts = $3 where id = $1', [q.placed, attempts, counts]);
  return q;
}
/** Sits it: A right or not, B always right, the written answer typed unless `blank`. */
async function sit(q, { kid = null, a = true, blank = false, course = c } = {}) {
  kid ??= await enrollStudent(s, course.periods[0].code, 'kid');
  const { r } = await one(kid, 'select public.start_assessment_attempt($1) as r', [q.placed]);
  const p = { kid, attempt: r.attempt_id, paper: r.paper, at: Object.fromEntries(r.paper.map((x) => [x.question_id, x.position])) };
  for (const [id, right] of q.a ? [[q.a, a], [q.b, true]] : []) {
    const [k] = await s.owner(`select ${right ? 'correct_choice_id' : '(select ch.id from public.question_choices ch where ch.question_id = k.question_id and ch.id <> k.correct_choice_id)'} as id from public.question_answer_keys k where k.question_id = $1`, [id]);
    await s.as(kid, 'select public.save_assessment_answer($1, $2, $3, false)', [p.attempt, id, k.id]);
  }
  if (q.written && !blank) await s.as(kid, 'select public.save_assessment_given_answer($1, $2, $3::jsonb, false)', [p.attempt, q.written, JSON.stringify({ text: 'Less dense', html: null })]);
  await s.as(kid, 'select public.submit_assessment_attempt($1)', [p.attempt]);
  return p;
}
const grade = (p, question, points, comment = null) => s.as(t, 'select public.grade_test_answer($1, $2, $3, $4)', [p.attempt, question, points, comment]);
const finish = async (q, p, points = 4) => {
  await grade(p, q.written, points);
  await grade(p, q.paper, 2);
};
const result = async (p) => (await one(p.kid, 'select public.get_assessment_result($1) as r', [p.attempt])).r;
const page = async (kid, course = c) => (await one(kid, 'select public.my_grades_page($1) as r', [course.courseId])).r;
const itemOf = (g, q) => g.items.find((i) => i.item_id === q.placed);
const news = (kid) => s.as(kid, 'select assignment_id, part, has_note, from_attempt, waiting_attempt, at from public.my_score_news()');
const forTeacher = async (uid, q) =>
  (await s.as(uid, 'select student_id, earned::float, possible::float, scored, waiting, waiting_points::float, shown, in_class from public.test_scores_so_far($1)', [q.testId]));

test('right after submitting: points on the questions scored right away, how many wait, and nothing else', async () => {
  const q = await quiz();
  const p = await sit(q, { a: false });
  const r = await result(p);
  assert.equal(r.released, false);
  assert.equal(r.being_graded, true);
  assert.deepEqual(r.so_far, {
    earned: 5, possible: 8, scored: 2, waiting: 2, waiting_points: 6, waiting_numbers: [p.at[q.written], p.at[q.paper]].sort(),
    attempt_number: 1, attempt_counts: 'highest', attempts: 1, kind: 'quiz', teacher: teacherName, counts: true, late: false,
  });
  // Nothing about the paper itself: only these keys are ever sent.
  assert.deepEqual(Object.keys(r).sort(), ['being_graded', 'closes_at', 'finished', 'others_so_far', 'released', 'results_release', 'so_far', 'status', 'submitted_at']);
  assert.deepEqual(await s.as(p.kid, 'select * from public.assessment_attempt_scores where attempt_id = $1', [p.attempt]), [], 'the stored score, with each question\'s points, stays closed');
  assert.deepEqual(await s.as(p.kid, 'select * from public.assessment_answer_grades'), []);
  const [mine] = await s.as(p.kid, 'select released, points_earned, points_possible, score_percent, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [q.placed]);
  assert.deepEqual(mine, { released: false, points_earned: null, points_possible: null, score_percent: null, counted_attempt_id: null });
  assert.equal((await one(p.kid, 'select public.my_missed_skills($1) as r', [q.placed]))?.r ?? null, null, 'practice of what they missed waits for the final score');
});

test('points the teacher gives stay hidden until the whole paper is done; then the final score, in its two parts', async () => {
  const q = await quiz();
  const p = await sit(q);
  const before = (await result(p)).so_far;
  await grade(p, q.written, 1, 'Say why.');
  const r = await result(p);
  assert.deepEqual(r.so_far, before, 'one answer graded: nothing about it shows');
  assert.ok(!JSON.stringify(r).includes('Say why'));
  assert.deepEqual(await news(p.kid), []);
  await grade(p, q.paper, 2);
  const done = await result(p);
  assert.equal(done.released, true);
  assert.equal(Number(done.points_earned), 11);
  assert.deepEqual(done.parts, { earned: 8, possible: 8, hand: 2, hand_earned: 3, hand_possible: 6, teacher: teacherName });
  assert.equal(done.so_far, undefined);
  assert.deepEqual((await news(p.kid)).map((n) => [n.assignment_id, n.part]), [[q.placed, 'final']]);
  // Points taken back: it's a score so far again.
  await grade(p, q.paper, null);
  assert.deepEqual((await result(p)).so_far, before);
});

test('only when the score itself could be shown: not before it closes, is released, or while it\'s hidden', async () => {
  const later = await quiz({ release: 'after_close' });
  const p = await sit(later);
  assert.equal((await result(p)).so_far, null);
  assert.equal((await result(p)).being_graded, true);
  assert.equal(itemOf(await page(p.kid), later).so_far, null);
  assert.deepEqual(await news(p.kid), []);
  await s.owner("update public.assessment_assignments set closes_at = now() - interval '1 second' where id = $1", [later.placed]);
  assert.equal((await result(p)).so_far.earned, 8);

  const manual = await quiz({ release: 'manual' });
  const m = await sit(manual);
  assert.equal((await result(m)).so_far, null);
  assert.deepEqual((await forTeacher(t, manual)).map((x) => [x.earned, x.shown]), [[8, false]], 'the teacher sees it, and that the student doesn\'t');
  await s.as(t, 'select public.release_test_results($1)', [manual.placed]);
  assert.equal((await result(m)).so_far.earned, 8);
  assert.deepEqual((await news(m.kid)).map((n) => [n.assignment_id, n.part, n.has_note]), [[manual.placed, 'so_far', false]]);
  assert.deepEqual((await forTeacher(t, manual)).map((x) => x.shown), [true]);

  const { activity_id } = (await s.owner('select act.id as activity_id from public.activities act where act.assessment_id = $1', [manual.testId]))[0];
  await s.as(t, 'select public.set_scores_hidden($1, $2, true)', [activity_id, c.periods[0].id]);
  assert.equal((await result(m)).so_far, null);
  assert.equal(itemOf(await page(m.kid), manual).so_far, null);
  assert.deepEqual(await news(m.kid), []);
  await s.as(t, 'select public.set_scores_hidden($1, $2, false)', [activity_id, c.periods[0].id]);
});

test('Grades: the points so far beside work that isn\'t in the class grade, for the student and their observer', async () => {
  const course = await createCourse(s, t, 'Biology', ['P1']);
  const done = await quiz({ course, hand: false });
  const q = await quiz({ course });
  const first = await sit(done, { course, a: false });
  const alone = await page(first.kid, course);
  const p = await sit(q, { course, kid: first.kid });
  const g = await page(p.kid, course);
  const i = itemOf(g, q);
  assert.equal(i.so_far.earned, 8);
  assert.equal(i.released, false);
  assert.equal(i.status, 'score_hidden');
  for (const k of ['grade_pct', 'score_pct', 'earned', 'possible', 'set', 'filled']) assert.equal(i[k], null, k);
  assert.equal(itemOf(g, done).so_far, undefined, 'a score that\'s out has none');
  assert.deepEqual(itemOf(g, done), itemOf(alone, done), 'and nothing else in the grade moved');
  assert.equal(g.times[q.placed]?.counted_at ?? null, null);

  const observer = await createUser(s, 'observer');
  await linkObserver(s, observer, p.kid);
  assert.deepEqual(itemOf((await one(observer, 'select public.observer_grades_page($1, $2) as r', [p.kid, course.courseId])).r, q).so_far, i.so_far);
  assert.deepEqual(itemOf((await one(observer, 'select public.observer_class_grades($1) as r', [p.kid])).r[course.courseId], q).so_far, i.so_far);
  // Not linked: nothing. And an observer can't open the test itself.
  const stranger = await createUser(s, 'stranger');
  await linkObserver(s, stranger, await enrollStudent(s, course.periods[0].code, 'someone'));
  assert.equal((await one(stranger, 'select public.observer_grades_page($1, $2) as r', [p.kid, course.courseId])).r, null);
  await rejects(s.as(observer, 'select public.get_assessment_result($1)', [p.attempt]), '42501');
  assert.deepEqual(await news(observer), []);

  // The teacher's own view of the class grade doesn't count it either, or send the points as a score.
  const cell = await one(t, 'select score_percent, grade_pct, points_earned from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [q.placed, p.kid]);
  assert.deepEqual(cell, { score_percent: null, grade_pct: null, points_earned: null });
  await finish(q, p);
  const after = itemOf(await page(p.kid, course), q);
  assert.equal(after.so_far, undefined);
  assert.equal(Number(after.score_pct), 100);
});

test('nothing scored by itself: no score so far. An answer left blank still belongs to the teacher', async () => {
  const all = await quiz({ auto: false });
  const p = await sit(all);
  const r = await result(p);
  assert.equal(r.being_graded, true);
  assert.equal(r.so_far, null);
  assert.equal(itemOf(await page(p.kid), all).so_far, null);
  assert.deepEqual((await forTeacher(t, all)).map((x) => [x.scored, x.waiting, x.waiting_points, x.shown]), [[0, 2, 6, false]]);

  const q = await quiz();
  const b = await sit(q, { blank: true });
  const so = (await result(b)).so_far;
  assert.deepEqual([so.earned, so.possible, so.waiting, so.waiting_points], [8, 8, 2, 6]);
  assert.deepEqual((await forTeacher(t, q)).map((x) => [x.waiting, x.waiting_points]), [[1, 2]], 'the teacher has one left to grade');
  // The teacher gives the blank one points anyway: still not shown.
  await grade(b, q.written, 2);
  assert.deepEqual((await result(b)).so_far, so);
});

test('everything scored by itself: as before, with no two parts', async () => {
  const q = await quiz({ hand: false });
  const p = await sit(q);
  const r = await result(p);
  assert.equal(r.released, true);
  assert.equal(r.parts, null);
  assert.deepEqual((await news(p.kid)).map((n) => n.part), [null]);
  assert.deepEqual(await forTeacher(t, q), []);
});

test('a score for the whole paper settles it, with no parts to show', async () => {
  const q = await quiz();
  const p = await sit(q);
  await s.as(t, "select public.override_test_score($1, 90, 'Read it in class')", [p.attempt]);
  const r = await result(p);
  assert.equal(r.released, true);
  assert.equal(r.parts, null);
  assert.deepEqual(r.others_so_far, []);
  assert.deepEqual(await forTeacher(t, q), []);
});

test('several attempts, the highest counts: the finished score stays, and the new attempt has its own score so far', async () => {
  const q = await quiz({ attempts: 3 });
  const first = await sit(q, { a: false });
  await finish(q, first);
  const again = await sit(q, { kid: first.kid });
  const counted = await result(first);
  assert.equal(counted.released, true);
  assert.equal(Number(counted.points_earned), 11);
  assert.deepEqual(counted.others_so_far.map((x) => [x.attempt_number, x.earned, x.attempts, x.attempt_counts]), [[2, 8, 2, 'highest']]);
  assert.equal((await result(again)).so_far.attempt_number, 2);
  const i = itemOf(await page(first.kid), q);
  assert.equal(i.released, true);
  assert.equal(i.so_far, undefined, 'Grades keeps the score that counts');
  assert.deepEqual(await forTeacher(t, q), [], 'and so do the results');

  // Neither attempt finished: the latest one leads, with the other beside it.
  const both = await quiz({ attempts: 2, counts: 'average' });
  const x = await sit(both, { a: false });
  const y = await sit(both, { kid: x.kid });
  const latest = await result(y);
  assert.equal(latest.so_far.earned, 8);
  assert.deepEqual(latest.others_so_far.map((o) => [o.attempt_number, o.earned]), [[1, 5]]);

  // The latest counts: an earlier attempt no longer matters.
  const last = await quiz({ attempts: 2, counts: 'latest' });
  const m = await sit(last, { a: false });
  const n = await sit(last, { kid: m.kid });
  assert.deepEqual((await result(n)).others_so_far, []);
  assert.equal((await result(n)).so_far.earned, 8);
});

test('news with several attempts: never "final" while another one could change it', async () => {
  const last = async (kid) => (await news(kid)).map((n) => [n.part, n.from_attempt, n.waiting_attempt]);
  for (const [counts, before, during] of [
    ['highest', ['final', null, null], [['now', 1, 2]]],
    // The latest one leads, and it has no score yet: on_submit already showed its part.
    ['average', ['final', null, null], []],
    ['latest', ['final', null, null], []],
  ]) {
    const q = await quiz({ attempts: 2, counts });
    const first = await sit(q);
    await finish(q, first);
    assert.deepEqual(await last(first.kid), [before], counts);
    const again = await sit(q, { kid: first.kid, a: false });
    assert.deepEqual(await last(first.kid), during, counts);
    await finish(q, again);
    assert.deepEqual(await last(first.kid), [before], `${counts}, all graded`);
  }
  // The average, with the later attempt finished first.
  const q = await quiz({ attempts: 2, counts: 'average' });
  const first = await sit(q);
  const again = await sit(q, { kid: first.kid });
  await finish(q, again);
  assert.deepEqual(await last(first.kid), [['now', null, 1]]);
});

test('the average counts: a finished attempt stays in view while a newer one is graded, and no average or grade yet', async () => {
  const q = await quiz({ attempts: 3, counts: 'average' });
  const first = await sit(q, { a: false });
  assert.deepEqual((await result(first)).finished, []);
  await finish(q, first);
  const again = await sit(q, { kid: first.kid });
  const r = await result(again);
  assert.equal(r.released, false);
  assert.deepEqual(r.finished, [{ attempt_number: 1, points_earned: 11, points_possible: 14, score_percent: 78.57, overridden: false, late_deduction: 0 }]);
  assert.equal(r.so_far.attempt_number, 2);
  const i = itemOf(await page(first.kid), q);
  assert.deepEqual([i.released, i.score_pct, i.earned], [false, null, null], 'the class grade waits for both');
  // Points on one answer of the new attempt don't change it; an earlier attempt back in grading isn't finished.
  await grade(again, q.written, 3);
  assert.deepEqual((await result(again)).finished, r.finished);
  await grade(first, q.paper, null);
  assert.deepEqual((await result(again)).finished, []);
  await grade(first, q.paper, 2);
  // Hidden scores hide it too.
  const [{ id: activity }] = await s.owner('select id from public.activities where assessment_id = $1', [q.testId]);
  await s.as(t, 'select public.set_scores_hidden($1, $2, true)', [activity, c.periods[0].id]);
  assert.deepEqual((await result(again)).finished, []);
  await s.as(t, 'select public.set_scores_hidden($1, $2, false)', [activity, c.periods[0].id]);
  await grade(again, q.paper, 2);
  assert.deepEqual((await result(again)).finished.map((f) => f.attempt_number), [2, 1], 'all graded: what the average is made of');

  // Only for the average: the highest has it on top already, and with the latest it no longer matters.
  const latest = await quiz({ attempts: 2, counts: 'latest' });
  const m = await sit(latest);
  await finish(latest, m);
  assert.deepEqual((await result(await sit(latest, { kid: m.kid }))).finished, []);
});

test('all graded, in either order: every rule gives one score, the same on the quiz page, in Grades and for the observer', async () => {
  for (const [counts, pct] of [['highest', 85.71], ['latest', 71.43], ['average', 78.57]]) {
    for (const order of [['first', 'again'], ['again', 'first']]) {
      const why = `${counts}, ${order[0]} graded first`;
      const q = await quiz({ attempts: 2, counts });
      const first = await sit(q);
      const again = await sit(q, { kid: first.kid });
      const p = { first, again };
      // 12 and 10 of 14.
      for (const o of order) await finish(q, p[o], o === 'first' ? 2 : 0);
      const mine = await one(first.kid, 'select released, score_percent::float as pct, points_earned::float as pts, counted_attempt_id as id from public.my_tests where assessment_assignment_id = $1', [q.placed]);
      assert.deepEqual([mine.released, mine.pct, mine.pts], [true, pct, Math.round(pct * 14) / 100 === mine.pts ? mine.pts : NaN], why);
      const item = itemOf(await page(first.kid), q);
      assert.deepEqual([item.released, Number(item.score_pct), Number(item.earned)], [true, mine.pct, mine.pts], why);
      const observer = await createUser(s, 'observer');
      await linkObserver(s, observer, first.kid);
      const seen = itemOf((await one(observer, 'select public.observer_grades_page($1, $2) as r', [first.kid, c.courseId])).r, q);
      assert.deepEqual([seen.released, Number(seen.score_pct), Number(seen.earned)], [true, mine.pct, mine.pts], why);
      const r = await result(mine.id === first.attempt ? first : again);
      assert.equal(r.attempt_counts, counts);
      assert.deepEqual(r.others_so_far, [], why);
      if (counts === 'average') assert.deepEqual(r.finished.map((f) => [f.attempt_number, f.points_earned]), [[2, 10], [1, 12]], why);
      else {
        assert.deepEqual(r.finished, [], why);
        assert.equal(Number(r.score_percent), mine.pct, why);
      }
      // Home: a final score, from the last grading that could change it.
      const [n] = await news(first.kid);
      assert.deepEqual([n.part, n.from_attempt, n.waiting_attempt], ['final', null, null], why);
      if (counts === 'average') {
        const [{ at }] = await s.owner('select max(graded_at) as at from public.assessment_answer_grades where attempt_id = any($1::uuid[])', [[first.attempt, again.attempt]]);
        assert.equal(+n.at, +at, `${why}: news when the average changed`);
      }
    }
  }
});

test('ungraded, excused and late', async () => {
  const free = await quiz({ graded: false });
  assert.equal((await result(await sit(free))).so_far.counts, false);

  const q = await quiz();
  const p = await sit(q);
  const [{ id: activity }] = await s.owner('select id from public.activities where assessment_id = $1', [q.testId]);
  await s.as(t, 'select public.set_work_excused($1, $2, true, false)', [activity, p.kid]);
  assert.equal((await result(p)).so_far.counts, false);
  assert.equal(itemOf(await page(p.kid), q).so_far, undefined);
  assert.deepEqual(await news(p.kid), []);
  assert.deepEqual((await forTeacher(t, q)).map((x) => x.in_class), [false]);

  const course = await createCourse(s, t, 'Physics', ['P1']);
  await s.as(t, 'select public.save_late_policy_draft($1, $2::jsonb)', [course.courseId, JSON.stringify({ missing_on: false, missing_percent: 0, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 0 })]);
  await s.as(t, 'select public.apply_late_policy($1)', [course.courseId]);
  const l = await quiz({ course });
  await s.owner("update public.assessment_assignments set due_at = now() - interval '10 minutes' where id = $1", [l.placed]);
  const late = await sit(l, { course });
  assert.equal((await result(late)).so_far.late, true);
  assert.equal((await result(late)).so_far.earned, 8, 'the points as they were earned');
  await s.as(t, 'select public.set_late_waiver($1, $2, $3, true)', ['assessment', l.placed, late.kid]);
  assert.equal((await result(late)).so_far.late, false);
  // Graded: the score before the deduction, and the deduction, which add up to the grade.
  await finish(l, late);
  const of = async () => {
    const [r, [mine]] = [await result(late), await s.as(late.kid, 'select score_percent::float as pct, points_earned::float as points from public.my_tests where assessment_assignment_id = $1', [l.placed])];
    return [r.points_earned, r.score_percent, r.late_deduction, mine.points, mine.pct];
  };
  const waived = await of();
  assert.deepEqual([waived[2], waived[3], waived[4]], [0, waived[0], waived[1]]);
  await s.as(t, 'select public.set_late_waiver($1, $2, $3, false)', ['assessment', l.placed, late.kid]);
  const off = await of();
  assert.deepEqual(off.slice(0, 3), [waived[0], waived[1], 10]);
  assert.ok(Math.abs(off[4] - (waived[1] - 10)) < 0.01 && off[3] < waived[3]);
});

test('who may ask: only the student for their own, only the class\'s teachers, and a helper only for their periods', async () => {
  const q = await quiz();
  const p = await sit(q);
  const other = await enrollStudent(s, c.periods[0].code, 'other');
  const outside = await createTeacher(s, await createAdmin(s));
  await rejects(s.as(other, 'select public.get_assessment_result($1)', [p.attempt]), '42501');
  assert.deepEqual(await news(other), []);
  for (const uid of [p.kid, other, outside]) await rejects(forTeacher(uid, q), '42501');
  for (const f of ['private.score_so_far', 'private.score_parts', 'private.other_scores_so_far', 'private.finished_attempt_scores', 'private.results_out'])
    for (const uid of [p.kid, t]) await rejects(s.as(uid, `select ${f}($1)`, [p.attempt]), '42501');

  const [one1, one2] = [await createTeacher(s, await createAdmin(s)), await createTeacher(s, await createAdmin(s))];
  for (const [who, period] of [[one1, c.periods[0].id], [one2, c.periods[1].id]])
    await s.as(t, "select public.add_class_teacher($1, $2, 'helper', $3::uuid[], null, true)", [c.courseId, who, [period]]);
  assert.deepEqual((await forTeacher(one1, q)).map((x) => x.student_id), [p.kid]);
  assert.deepEqual(await forTeacher(one2, q), []);
});

test('the Test student is listed for the teacher, and in no count', async () => {
  const q = await quiz();
  const { r } = await one(t, 'select public.open_test_student($1) as r', [c.periods[0].id]);
  await sit(q, { kid: r.student_id });
  await sit(q);
  assert.deepEqual((await forTeacher(t, q)).map((x) => x.in_class).sort(), [false, true]);
});

test('before they start: whether the teacher grades none, some or all of it', async () => {
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  const ask = async (q, uid = kid) => (await one(uid, 'select public.my_test_hand_graded($1) as r', [q.placed])).r;
  assert.equal(await ask(await quiz({ hand: false })), 'none');
  const some = await quiz();
  assert.equal(await ask(some), 'some');
  assert.equal(await ask(await quiz({ auto: false })), 'all');
  const elsewhere = await enrollStudent(s, c.periods[1].code, 'elsewhere');
  await rejects(ask(some, elsewhere), '42501');
  await rejects(ask(some, t), '42501');
});
