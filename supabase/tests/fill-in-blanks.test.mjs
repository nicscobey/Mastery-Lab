// K3: Fill in the blanks (docs/canvas-import-phase-2-design.md step 2;
// docs/review/fill-in-blanks.md). A teacher writes a sentence with blanks:
// typed (exact, one typo, contains; capitals only when asked), number
// blanks (4 = 4.0) and dropdowns. Practice counts it right only when every
// blank is right; a test gives part points, right blanks / blanks. Students
// never read the key, before or after, and a crafted direct call scores what
// the page would.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  answer, buildCourse, createAdmin, createAssignment, createCourse, createPublishedReview, createTeacher, dealCard,
  enrollStudent, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('fill-in-blanks');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

const PROMPT = 'Fe(OH)2 is iron(II) [blank 1]. NaCl is [blank 2]. Balance: [blank 3] H2 + O2. Symbol: [blank 4]';
const BLANKS = [
  { kind: 'typed', answers: ['hydroxide'], rule: 'typo', match_case: false },
  { kind: 'dropdown', options: ['ionic', 'covalent', 'metallic'], correct: 1, shuffle: true },
  { kind: 'typed', answers: [' 2 ', ''], rule: 'exact' },
  { kind: 'typed', answers: ['Co'], rule: 'exact', match_case: true },
];
const RIGHT = ['hydroxide', 'ionic', '2', 'Co'];

test('writing: blanks and their key; the key is teacher-only; bad blanks say what to fix; copies keep it', async () => {
  const course = await buildCourse(s, admin);
  const t = course.teacherId;
  const { id: skill } = await one(t, "select public.create_objective(c.course_id, null, null, 'Names', null) as id from public.classes c where c.id = $1", [course.classId]);
  const { q } = await one(t, 'select public.create_blanks_question($1, $2, $3::jsonb, $4) as q', [skill, PROMPT, JSON.stringify(BLANKS), 'Because']);
  const [row] = await s.owner('select answer_type from public.questions where id = $1', [q]);
  assert.equal(row.answer_type, 'blanks');
  const keys = await s.as(t, 'select position, kind, answers, correct_option, rule, match_case from public.question_blank_keys where question_id = $1 order by position', [q]);
  assert.deepEqual(keys.map((k) => [k.position, k.kind, k.answers, k.correct_option, k.rule, k.match_case]), [
    [1, 'typed', ['hydroxide'], null, 'typo', false],
    [2, 'dropdown', ['ionic', 'covalent', 'metallic'], 1, 'exact', true],
    // Every answer a plain number: checked as a number; the empty extra is dropped.
    [3, 'number', ['2'], null, 'exact', false],
    [4, 'typed', ['Co'], null, 'exact', true],
  ]);

  const bad = [
    [[], /at least one blank/],
    [[{ kind: 'typed', answers: [' '] }], /blank 1 needs a right answer/],
    [[{ kind: 'dropdown', options: ['only'], correct: 1 }], /blank 1 needs 2 to 20 options/],
    [[{ kind: 'dropdown', options: ['a', 'b'], correct: 3 }], /mark the right option for blank 1/],
    [[{ kind: 'dropdown', options: ['a', 'a'], correct: 1 }], /same option twice/],
    [Array.from({ length: 21 }, () => ({ kind: 'typed', answers: ['x'] })), /up to 20 blanks/],
  ];
  for (const [b, message] of bad) {
    await rejects(s.as(t, 'select public.create_blanks_question($1, $2, $3::jsonb, null)', [skill, 'X [blank 1]', JSON.stringify(b)]), '22023', message);
  }
  // The text's blanks must match the key.
  await rejects(s.as(t, 'select public.create_blanks_question($1, $2, $3::jsonb, null)', [skill, 'No blank here', JSON.stringify(BLANKS.slice(0, 1))]), '22023', /don't match/);
  await rejects(s.as(t, 'select public.create_blanks_question($1, $2, $3::jsonb, null)', [skill, '[blank 2] then [blank 1]', JSON.stringify(BLANKS.slice(0, 2))]), '22023', /don't match/);
  // Another teacher can't write in this skill, or read the key.
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.create_blanks_question($1, $2, $3::jsonb, null)', [skill, PROMPT, JSON.stringify(BLANKS)]), '42501');
  assert.deepEqual(await s.as(other, 'select * from public.question_blank_keys where question_id = $1', [q]), []);

  // Editing: to one answer (the blanks go), then back to blanks.
  await s.as(t, "select public.update_question($1, $2, 'One now', array['a','b'], 1, null)", [q, skill]);
  const [n1] = await s.owner('select count(*)::int as n from public.question_blank_keys where question_id = $1', [q]);
  assert.equal(n1.n, 0);
  await s.as(t, 'select public.update_blanks_question($1, $2, $3, $4::jsonb, $5)', [q, skill, PROMPT, JSON.stringify(BLANKS), 'Because']);
  await s.as(t, 'select public.activate_question($1)', [q]);
  // An active one with a blank's key taken away fails at commit.
  await rejects(s.owner('delete from public.question_blank_keys where question_id = $1 and position = 4', [q]), '23514');

  // Duplicate keeps the blanks (the explanation too).
  const { d } = await one(t, 'select public.duplicate_question($1) as d', [q]);
  const dk = await s.owner('select position, kind, answers from public.question_blank_keys where question_id = $1 order by position', [d]);
  assert.deepEqual(dk.map((k) => k.kind), ['typed', 'dropdown', 'number', 'typed']);
  const [de] = await s.owner('select explanation from public.question_answer_keys where question_id = $1', [d]);
  assert.equal(de.explanation, 'Because');
  // Videos don't take them yet.
  const [{ n }] = await s.owner("select count(*)::int as n from pg_proc where proname = 'add_video_question_from_bank' and prosrc like '%Fill in the blanks%'");
  assert.equal(n, 1);
});

test('the check: exact, one typo, contains, capitals, numbers, dropdowns, spaces', async () => {
  const course = await buildCourse(s, admin);
  const t = course.teacherId;
  const { id: skill } = await one(t, "select public.create_objective(c.course_id, null, null, 'Rules', null) as id from public.classes c where c.id = $1", [course.classId]);
  const blanks = [
    { kind: 'typed', answers: ['carbon dioxide'], rule: 'exact' },
    { kind: 'typed', answers: ['hydroxide'], rule: 'typo' },
    { kind: 'typed', answers: ['oxygen'], rule: 'contains' },
    { kind: 'typed', answers: ['NaCl'], rule: 'exact', match_case: true },
    { kind: 'typed', answers: ['4', '4.5'] },
    { kind: 'dropdown', options: ['H₂O', 'CO₂'], correct: 2, shuffle: false },
  ];
  const prompt = blanks.map((_, i) => `[blank ${i + 1}]`).join(' ');
  const { q } = await one(t, 'select public.create_blanks_question($1, $2, $3::jsonb, null) as q', [skill, prompt, JSON.stringify(blanks)]);
  const check = async (answers) => (await s.owner('select is_correct, right_count, total, results from private.check_blanks_answer($1, $2::text[])', [q, answers]))[0];
  let r = await check(['  Carbon   dioxide ', 'hydroxid', 'it is oxygen gas', 'NaCl', '4.0', 'CO₂']);
  assert.deepEqual(r.results, [true, true, true, true, true, true]);
  assert.equal(r.is_correct, true);
  r = await check(['carbon-dioxide', 'hydroxde ', 'oxy', 'nacl', '+4.50', 'H₂O']);
  assert.deepEqual(r.results, [false, true, false, false, true, false]);
  assert.equal(r.right_count, 2);
  r = await check(['', 'hidroxyde', 'OXYGEN', 'NaCl ', 'four', 'co₂']);
  assert.deepEqual(r.results, [false, false, true, true, false, false]);
  // The wrong number of blanks is refused.
  await rejects(s.owner('select * from private.check_blanks_answer($1, $2::text[])', [q, ['a']]), '22023');
  // A dropdown's options stay in order when shuffling is off; widths are rounded.
  const [lay] = await s.owner("select private.blank_layout($1, 'seed') as l", [q]);
  assert.deepEqual(lay.l[5].options, ['H₂O', 'CO₂']);
  assert.deepEqual(lay.l.map((b) => b.width), [16, 16, 10, 6, 6, null]);
  assert.ok(!JSON.stringify(lay.l).includes('carbon'));
});

/** A skill of 10 active questions, one of them Fill in the blanks, assigned for practice. */
async function practiceSetup() {
  const course = await buildCourse(s, admin);
  const t = course.teacherId;
  const student = await enrollStudent(s, course.code, 'blanker');
  const { id: skill } = await one(t, "select public.create_objective(c.course_id, null, null, 'Blank practice', null) as id from public.classes c where c.id = $1", [course.classId]);
  const { q } = await one(t, 'select public.create_blanks_question($1, $2, $3::jsonb, $4) as q', [skill, PROMPT, JSON.stringify(BLANKS), 'Because']);
  await s.as(t, 'select public.activate_question($1)', [q]);
  for (let i = 0; i < 9; i += 1) {
    const { q: o } = await one(t, "select public.create_question($1, 'One', array['R','W1','W2','W3'], 1, null) as q", [skill]);
    await s.as(t, 'select public.activate_question($1)', [o]);
  }
  const reviewId = await createPublishedReview(s, t, [skill], 'Blank practice');
  const assignmentId = await createAssignment(s, t, { reviewId, classId: course.classId });
  const attempt = await startAttempt(s, student, assignmentId);
  return { t, student, q, attempt };
}

async function dealTo(student, attemptId, q) {
  for (let i = 0; i < 12; i += 1) {
    const card = await dealCard(s, student, attemptId);
    const [item] = await s.owner('select question_id from public.attempt_items where id = $1', [card.item_id]);
    if (item.question_id === q) return card;
    await answer(s, student, card.item_id, true);
  }
  throw new Error('never dealt');
}

test('practice: every blank must be filled and right; the card has no key; the answers only after answering', async () => {
  const { student, q, attempt } = await practiceSetup();
  for (const table of ['question_blank_keys', 'question_answer_keys']) {
    assert.deepEqual(await s.as(student, `select * from public.${table} where question_id = $1`, [q]), [], table);
  }
  const card = await dealTo(student, attempt.attempt_id, q);
  assert.equal(card.answer_type, 'blanks');
  assert.equal(card.blanks.length, 4);
  assert.deepEqual([...card.blanks[1].options].sort(), ['covalent', 'ionic', 'metallic']);
  const text = JSON.stringify(card);
  for (const secret of ['hydroxide', '"Co"', 'blanks_shown']) assert.ok(!text.includes(secret), secret);
  // An empty blank, the wrong count, or the wrong kind of call: refused.
  await rejects(s.as(student, 'select public.submit_blanks_response($1, $2::text[])', [card.item_id, ['hydroxide', 'ionic', '', 'Co']]), '22023', /every blank/);
  await rejects(s.as(student, 'select public.submit_blanks_response($1, $2::text[])', [card.item_id, ['hydroxide']]), '22023');
  await rejects(s.as(student, "select public.submit_number_response($1, '2', null)", [card.item_id]), '22023');
  // Before answering, the payload never carries the right answers.
  const [{ p }] = await s.owner('select private.attempt_payload($1, true) as p', [attempt.attempt_id]);
  assert.ok(!JSON.stringify(p).includes('hydroxide'));
  // One wrong (capitals must match on Co): wrong, with per-blank results and the answers.
  const { r } = await one(student, 'select public.submit_blanks_response($1, $2::text[]) as r', [card.item_id, ['hydroxid', 'ionic', '2.0', 'CO']]);
  assert.equal(r.is_correct, false);
  assert.deepEqual(r.blank_results, [true, true, true, false]);
  assert.deepEqual(r.blanks_shown, RIGHT);
  const [row] = await s.owner('select is_correct, blank_answers from public.question_responses where attempt_item_id = $1', [card.item_id]);
  assert.deepEqual(row, { is_correct: false, blank_answers: ['hydroxid', 'ionic', '2.0', 'CO'] });
  // A crafted insert claiming it was right is refused (I26).
  await rejects(s.owner(`insert into public.question_responses (attempt_item_id, attempt_id, student_id, question_id, objective_id, blank_answers, is_correct, answered_at, response_seq)
                          select i.id, i.attempt_id, $2, $3, (select objective_id from public.questions where id = $3), $4::text[], true, now(), 99
                            from public.attempt_items i where i.id = $1`, [card.item_id, student, q, ['x', 'ionic', '2', 'Co']]), '23514');
  // After answering, the student still can't read the key tables.
  assert.deepEqual(await s.as(student, 'select * from public.question_blank_keys where question_id = $1', [q]), []);
});

test('practice: every blank right is right', async () => {
  const { student, q, attempt } = await practiceSetup();
  const card = await dealTo(student, attempt.attempt_id, q);
  const { r } = await one(student, 'select public.submit_blanks_response($1, $2::text[]) as r', [card.item_id, [' Hydroxide', 'ionic', '2', 'Co']]);
  assert.equal(r.is_correct, true);
});

async function testSetup(students = 1) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const kids = [];
  for (let i = 0; i < students; i += 1) kids.push(await enrollStudent(s, c.periods[0].code, `student ${i + 1}`));
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Blank quiz', 'quiz') as id", [c.courseId]);
  const { id: blankQ } = await one(t, 'select public.create_test_blanks_question($1, null, $2, $3::jsonb, null, 4) as id', [testId, PROMPT, JSON.stringify(BLANKS)]);
  const { id: oneQ } = await one(t, "select public.create_test_question($1, null, 'Pick one', array['R','W1','W2','W3'], 1, null, 1) as id", [testId]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aa } = await one(t, `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id`,
    [testId, c.periods[0].id]);
  return { t, kids, testId, blankQ, oneQ, aa };
}
const start = async (uid, aaId) => (await one(uid, 'select public.start_assessment_attempt($1) as r', [aaId])).r;
const submit = async (uid, attemptId) => (await one(uid, 'select public.submit_assessment_attempt($1) as r', [attemptId])).r;
const saveBlanks = (uid, attemptId, q, blanks) =>
  s.as(uid, 'select public.save_assessment_blanks_answer($1, $2, $3::text[], false) as r', [attemptId, q, blanks]);

test('tests: part points per blank; every blank right is correct; the key stays hidden', async () => {
  const cases = [
    [RIGHT, 4, true],
    [['hydroxide', 'ionic', '2', 'CO'], 3, false],
    [['', 'covalent', '2', ''], 1, false],
    [['x', 'metallic', '3', 'co'], 0, false],
    [null, 0, false],
  ];
  const { t, kids, blankQ, oneQ, aa } = await testSetup(cases.length);
  for (const [i, [blanks, pts, ok]] of cases.entries()) {
    const r = await start(kids[i], aa);
    const paperQ = r.paper.find((x) => x.question_id === blankQ);
    assert.equal(paperQ.answer_type, 'blanks');
    assert.equal(paperQ.blanks.length, 4);
    assert.ok(!JSON.stringify(r).includes('hydroxide'));
    assert.deepEqual(await s.as(kids[i], 'select * from public.question_blank_keys where question_id = $1', [blankQ]), []);
    if (blanks) await saveBlanks(kids[i], r.attempt_id, blankQ, blanks);
    await submit(kids[i], r.attempt_id);
    const [sc] = await s.owner('select points_earned::float as p, points_possible::float as pp, item_results from public.assessment_attempt_scores where attempt_id = $1', [r.attempt_id]);
    const item = sc.item_results.find((x) => x.question_id === blankQ);
    assert.equal(item.correct, ok, JSON.stringify(blanks));
    assert.equal(Number(item.points), pts, JSON.stringify(blanks));
    assert.equal(sc.pp, 5);
    // The one-answer item has exactly the keys it always had.
    assert.deepEqual(Object.keys(sc.item_results.find((x) => x.question_id === oneQ)).sort(), ['choice_id', 'correct', 'points', 'question_id']);
  }
  const [stat] = await s.as(t, 'select answered, right_count from public.assessment_item_stats where question_id = $1', [blankQ]);
  assert.deepEqual(stat, { answered: cases.length - 1, right_count: 1 });
});

test('tests: a crafted call scores what the page would; empty clears; the review shows each blank once answers are shown', async () => {
  const { kids, blankQ, aa, testId, t } = await testSetup(1);
  const [kid] = kids;
  // Opening it again locks them out where leaving does (leaving-a-test.test.mjs).
  await s.owner('update public.assessments set lock_on_leave = false where id = $1', [testId]);
  const r = await start(kid, aa);
  // Wrong kind of call, the wrong number of blanks: refused.
  await rejects(s.as(kid, "select public.save_assessment_number_answer($1, $2, '2', null, false)", [r.attempt_id, blankQ]), '22023');
  await rejects(saveBlanks(kid, r.attempt_id, blankQ, ['a', 'b']), '22023');
  // Every blank empty clears.
  await saveBlanks(kid, r.attempt_id, blankQ, ['hydroxide', '', '', '']);
  await saveBlanks(kid, r.attempt_id, blankQ, ['', '', '', '']);
  const [cleared] = await s.owner('select blank_answers from public.assessment_answers where attempt_id = $1 and question_id = $2', [r.attempt_id, blankQ]);
  assert.equal(cleared.blank_answers, null);
  await saveBlanks(kid, r.attempt_id, blankQ, ['hydroxide', 'ionic', '', '']);
  // A direct write to the table changes nothing.
  await s.as(kid, 'update public.assessment_answers set blank_answers = $3::text[] where attempt_id = $1 and question_id = $2', [r.attempt_id, blankQ, RIGHT]).catch(() => null);
  const [x] = await s.owner('select blank_answers from public.assessment_answers where attempt_id = $1 and question_id = $2', [r.attempt_id, blankQ]);
  assert.deepEqual(x.blank_answers, ['hydroxide', 'ionic', '', '']);
  // The paper brings them back after a reload.
  const again = await start(kid, aa);
  const p = again.paper.find((i) => i.question_id === blankQ);
  assert.deepEqual(p.blank_answers, ['hydroxide', 'ionic', '', '']);
  const live = (await one(t, 'select public.get_assessment_live($1) as r', [testId])).r;
  assert.ok(/"answered": ?1/.test(JSON.stringify(live)));
  await submit(kid, r.attempt_id);
  const [sc] = await s.owner('select points_earned::float as p from public.assessment_attempt_scores where attempt_id = $1', [r.attempt_id]);
  assert.equal(sc.p, 2);
  // No right answers while the quiz is open; once it closes, each blank.
  const open = (await one(kid, 'select public.get_assessment_result($1) as r', [r.attempt_id])).r;
  assert.equal(open.answers ?? null, null);
  assert.ok(!JSON.stringify(open).includes('hydroxide'));
  await s.owner(`update public.assessment_assignments
                    set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 minute' where id = $1`, [aa]);
  const res = (await one(kid, 'select public.get_assessment_result($1) as r', [r.attempt_id])).r;
  const item = res.answers.find((a) => a.answer_type === 'blanks');
  assert.deepEqual(item.blank_answers, ['hydroxide', 'ionic', '', '']);
  assert.deepEqual(item.blank_results, [true, true, false, false]);
  assert.deepEqual(item.blanks_shown, RIGHT);
  assert.equal(Number(item.part), 0.5);
  assert.equal(item.blanks.length, 4);
});

test('copy: a test copy keeps the blanks', async () => {
  const { t, testId, blankQ } = await testSetup();
  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [testId]);
  const [cq] = await s.owner(`select i.question_id from public.assessment_items i join public.questions q on q.id = i.question_id
                               where i.assessment_id = $1 and q.answer_type = 'blanks'`, [copy]);
  assert.ok(cq && cq.question_id !== blankQ);
  const keys = await s.owner('select kind from public.question_blank_keys where question_id = $1 order by position', [cq.question_id]);
  assert.deepEqual(keys.map((k) => k.kind), ['typed', 'dropdown', 'number', 'typed']);
});
