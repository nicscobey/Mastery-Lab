// Migration 22: units, and practice and skills inside a class
// (docs/navigation-redesign-tech.md, phase 2). On screen a `courses` row is a
// "class", a `classes` row a "period", a `reviews` row a "practice" and a
// `learning_objectives` row a "skill".
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher,
  enrollStudent, practice,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('units');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const DENIED = /not found or not permitted/;
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const currentYear = async () => (await s.owner('select private.current_school_year() as y'))[0].y;

const newUnit = async (t, courseId, title) => (await one(t, 'select public.create_unit($1, $2) as id', [courseId, title])).id;
const newReview = async (t, courseId, unitId, title) =>
  (await one(t, 'select public.create_review($1, $2, $3, null) as id', [courseId, unitId, title])).id;
const newSkill = async (t, courseId, unitId, title) =>
  (await one(t, 'select public.create_objective($1, $2, null, $3, null) as id', [courseId, unitId, title])).id;
const activityOf = (reviewId) => s.owner('select * from public.activities where review_id = $1', [reviewId]).then((r) => r[0]);

// Titles in order, after checking the positions are exactly 1..n.
async function activityTitles(courseId, unitId) {
  const rows = await s.owner(
    `select r.title, a.position from public.activities a join public.reviews r on r.id = a.review_id
      where a.course_id = $1 and a.unit_id is not distinct from $2 order by a.position`,
    [courseId, unitId],
  );
  assert.deepEqual(rows.map((r) => r.position), rows.map((_, i) => i + 1), 'activity positions are 1..n');
  return rows.map((r) => r.title);
}
async function skillTitles(courseId, unitId) {
  const rows = await s.owner(
    `select lo.title, lo.position from public.learning_objectives lo
      where lo.course_id = $1 and lo.unit_id is not distinct from $2
     union all
     select lo.title, x.position from public.course_shared_skills x
       join public.learning_objectives lo on lo.id = x.objective_id
      where x.course_id = $1 and x.unit_id is not distinct from $2
     order by 2`,
    [courseId, unitId],
  );
  assert.deepEqual(rows.map((r) => r.position), rows.map((_, i) => i + 1), 'skill positions are 1..n');
  return rows.map((r) => r.title);
}

// ---------------------------------------------------------------------------
// Units

test('units: created at the end, renamed, reordered; one can be Current', async () => {
  const t = await createTeacher(s, admin);
  const { courseId } = await createCourse(s, t, 'Chem');
  const { courseId: other } = await createCourse(s, t, 'Bio');
  const u1 = await newUnit(t, courseId, 'Unit 1');
  const u2 = await newUnit(t, courseId, 'Unit 2');
  const u3 = await newUnit(t, courseId, 'Unit 3');
  const elsewhere = await newUnit(t, other, 'Cells');
  const units = async () =>
    (await s.owner('select title, position from public.units where course_id = $1 order by position', [courseId]))
      .map((u) => `${u.position}:${u.title}`);
  assert.deepEqual(await units(), ['1:Unit 1', '2:Unit 2', '3:Unit 3']);

  await s.as(t, 'select public.rename_unit($1, $2)', [u2, '  Unit 2: Atoms ']);
  await s.as(t, 'select public.reorder_units($1, $2::uuid[])', [courseId, [u3, u1, u2]]);
  assert.deepEqual(await units(), ['1:Unit 3', '2:Unit 1', '3:Unit 2: Atoms']);

  for (const list of [[u3, u1], [u3, u1, u2, elsewhere], [u3, u1, u1]]) {
    await assert.rejects(s.as(t, 'select public.reorder_units($1, $2::uuid[])', [courseId, list]), /each of the class's units once/);
  }
  await assert.rejects(s.as(t, 'select public.create_unit($1, $2)', [courseId, '  ']), /unit name needs 1 to 120/);
  await assert.rejects(s.as(t, 'select public.rename_unit($1, $2)', [u1, 'x'.repeat(121)]), /unit name needs 1 to 120/);

  const current = async () => (await s.owner('select current_unit_id from public.courses where id = $1', [courseId]))[0].current_unit_id;
  await s.as(t, 'select public.set_current_unit($1, $2)', [courseId, u1]);
  assert.equal(await current(), u1);
  await assert.rejects(s.as(t, 'select public.set_current_unit($1, $2)', [courseId, elsewhere]), /isn't in this class/);
  await s.as(t, 'select public.set_current_unit($1, null)', [courseId]);
  assert.equal(await current(), null);

  const t2 = await createTeacher(s, admin);
  await assert.rejects(s.as(t2, 'select public.create_unit($1, $2)', [courseId, 'X']), DENIED);
  await assert.rejects(s.as(t2, 'select public.rename_unit($1, $2)', [u1, 'X']), DENIED);
  await assert.rejects(s.as(t2, 'select public.reorder_units($1, $2::uuid[])', [courseId, [u1, u2, u3]]), DENIED);
  await assert.rejects(s.as(t2, 'select public.delete_unit($1)', [u1]), DENIED);
  await assert.rejects(s.as(t2, 'select public.set_current_unit($1, $2)', [courseId, u1]), DENIED);
});

test('delete_unit: its practice and skills move to the end of No unit, in order; nothing is lost', async () => {
  const t = await createTeacher(s, admin);
  const { courseId } = await createCourse(s, t, 'Chem');
  const { courseId: other } = await createCourse(s, t, 'Bio');
  const u1 = await newUnit(t, courseId, 'Unit 1');
  const u2 = await newUnit(t, courseId, 'Unit 2');
  await s.as(t, 'select public.set_current_unit($1, $2)', [courseId, u1]);
  await newReview(t, courseId, null, 'X');
  await newReview(t, courseId, u1, 'P');
  await newReview(t, courseId, u1, 'Q');
  await newSkill(t, courseId, null, 'S0');
  await newSkill(t, courseId, u1, 'S1');
  const shared = await newSkill(t, other, null, 'Shared');
  await s.as(t, 'select public.share_skill($1, $2, $3)', [shared, courseId, u1]);
  const [{ n: before }] = await s.owner('select count(*)::int as n from public.reviews where teacher_id = $1', [t]);

  await s.as(t, 'select public.delete_unit($1)', [u1]);

  assert.deepEqual(await activityTitles(courseId, null), ['X', 'P', 'Q']);
  assert.deepEqual(await skillTitles(courseId, null), ['S0', 'S1', 'Shared']);
  const units = await s.owner('select id, position from public.units where course_id = $1', [courseId]);
  assert.deepEqual(units, [{ id: u2, position: 1 }]);
  assert.equal((await s.owner('select current_unit_id from public.courses where id = $1', [courseId]))[0].current_unit_id, null);
  const [{ n: afterCount }] = await s.owner('select count(*)::int as n from public.reviews where teacher_id = $1', [t]);
  assert.equal(afterCount, before);
});

// ---------------------------------------------------------------------------
// Creating and placing practice and skills

test('create_review and create_objective add to the end of a unit; the old signatures use the default class', async () => {
  const t = await createTeacher(s, admin);
  const small = await createCourse(s, t, 'Small', ['P1']);
  const big = await createCourse(s, t, 'Big', ['P1', 'P2']);
  const unit = await newUnit(t, big.courseId, 'Unit 1');
  const elsewhere = await newUnit(t, small.courseId, 'Other');

  await newReview(t, big.courseId, unit, 'B');
  await newReview(t, big.courseId, unit, 'A');
  assert.deepEqual(await activityTitles(big.courseId, unit), ['B', 'A']);
  await assert.rejects(newReview(t, big.courseId, elsewhere, 'C'), /isn't in this class/);
  await newSkill(t, big.courseId, unit, 'Moles');
  await newSkill(t, big.courseId, unit, 'Atoms');
  assert.deepEqual(await skillTitles(big.courseId, unit), ['Moles', 'Atoms']);
  await assert.rejects(newSkill(t, big.courseId, elsewhere, 'C'), /isn't in this class/);

  // Old signatures: the open class with the most periods, No unit, at the end.
  const { id: oldReview } = await one(t, `select public.create_review('Old', null) as id`);
  const { id: oldSkill } = await one(t, `select public.create_objective(null, 'Old skill', null) as id`);
  const placed = await activityOf(oldReview);
  assert.equal(placed.course_id, big.courseId);
  assert.equal(placed.unit_id, null);
  const [lo] = await s.owner('select course_id, unit_id from public.learning_objectives where id = $1', [oldSkill]);
  assert.deepEqual(lo, { course_id: big.courseId, unit_id: null });

  // A teacher with no class gets "My class" (current school year).
  const t2 = await createTeacher(s, admin);
  const { id: lone } = await one(t2, `select public.create_objective(null, 'Lone', null) as id`);
  const [c] = await s.owner(
    `select co.name, co.school_year from public.learning_objectives lo
       join public.courses co on co.id = lo.course_id where lo.id = $1`,
    [lone],
  );
  assert.deepEqual(c, { name: 'My class', school_year: await currentYear() });

  await assert.rejects(s.as(t2, 'select public.create_review($1, null, $2, null)', [big.courseId, 'X']), DENIED);
  await assert.rejects(s.as(t2, 'select public.create_objective($1, null, null, $2, null)', [big.courseId, 'X']), DENIED);
});

test('duplicate_review puts the copy right after the original', async () => {
  const t = await createTeacher(s, admin);
  const { courseId } = await createCourse(s, t, 'Chem');
  const unit = await newUnit(t, courseId, 'Unit 1');
  await newReview(t, courseId, unit, 'A');
  const b = await newReview(t, courseId, unit, 'B');
  await newReview(t, courseId, unit, 'C');
  const { id: copy } = await one(t, 'select public.duplicate_review($1) as id', [b]);
  assert.deepEqual(await activityTitles(courseId, unit), ['A', 'B', 'B', 'C']);
  assert.equal((await activityOf(copy)).position, 3);
});

test('move_activity: within a unit, between units and No unit; out-of-range positions go to the end', async () => {
  const t = await createTeacher(s, admin);
  const { courseId } = await createCourse(s, t, 'Chem');
  const { courseId: other } = await createCourse(s, t, 'Bio');
  const u1 = await newUnit(t, courseId, 'Unit 1');
  const u2 = await newUnit(t, courseId, 'Unit 2');
  const elsewhere = await newUnit(t, other, 'Cells');
  const ids = {};
  for (const title of ['A', 'B', 'C']) ids[title] = (await activityOf(await newReview(t, courseId, u1, title))).id;
  ids.D = (await activityOf(await newReview(t, courseId, null, 'D'))).id;
  const move = (title, unit, position) =>
    s.as(t, 'select public.move_activity($1, $2, $3)', [ids[title], unit, position]);

  await move('C', u1, 1);
  assert.deepEqual(await activityTitles(courseId, u1), ['C', 'A', 'B']);
  await move('C', u1, 3);
  assert.deepEqual(await activityTitles(courseId, u1), ['A', 'B', 'C']);
  await move('A', u2, null);
  await move('D', u2, 1);
  assert.deepEqual(await activityTitles(courseId, u1), ['B', 'C']);
  assert.deepEqual(await activityTitles(courseId, u2), ['D', 'A']);
  assert.deepEqual(await activityTitles(courseId, null), []);
  await move('B', null, 99);
  await move('C', null, -5);
  assert.deepEqual(await activityTitles(courseId, null), ['C', 'B']);
  assert.deepEqual(await activityTitles(courseId, u1), []);

  await assert.rejects(move('A', elsewhere, 1), /isn't in this class/);
  const t2 = await createTeacher(s, admin);
  await assert.rejects(s.as(t2, 'select public.move_activity($1, null, 1)', [ids.A]), DENIED);
});

test('move_skill: home and shared skills share one order per unit; each class places a shared skill on its own', async () => {
  const t = await createTeacher(s, admin);
  const a = (await createCourse(s, t, 'Chem')).courseId;
  const b = (await createCourse(s, t, 'Honors')).courseId;
  const unitA = await newUnit(t, a, 'Unit 1');
  const a1 = await newSkill(t, a, null, 'a1');
  const b1 = await newSkill(t, b, null, 'b1');
  await newSkill(t, b, null, 'b2');
  await s.as(t, 'select public.share_skill($1, $2, null)', [b1, a]);
  const a2 = await newSkill(t, a, null, 'a2');
  assert.deepEqual(await skillTitles(a, null), ['a1', 'b1', 'a2']);

  await s.as(t, 'select public.move_skill($1, $2, null, 1)', [a2, a]);
  assert.deepEqual(await skillTitles(a, null), ['a2', 'a1', 'b1']);
  await s.as(t, 'select public.move_skill($1, $2, null, 2)', [a2, a]);
  assert.deepEqual(await skillTitles(a, null), ['a1', 'a2', 'b1']);
  await s.as(t, 'select public.move_skill($1, $2, null, 1)', [a2, a]);
  await s.as(t, 'select public.move_skill($1, $2, $3, null)', [b1, a, unitA]);
  assert.deepEqual(await skillTitles(a, null), ['a2', 'a1']);
  assert.deepEqual(await skillTitles(a, unitA), ['b1']);
  assert.deepEqual(await skillTitles(b, null), ['b1', 'b2'], 'its home class keeps its own place');

  await assert.rejects(s.as(t, 'select public.move_skill($1, $2, null, 1)', [a1, b]), /isn't in this class/);
  const t2 = await createTeacher(s, admin);
  await assert.rejects(s.as(t2, 'select public.move_skill($1, $2, null, 1)', [a1, a]), DENIED);
});

// ---------------------------------------------------------------------------
// Same-class rules

test('same class: a practice uses skills of its class, and is assigned only to periods of its class', async () => {
  const t = await createTeacher(s, admin);
  const a = await createCourse(s, t, 'Chem', ['P1']);
  const b = await createCourse(s, t, 'Honors', ['P3']);
  const sa = (await createObjective(s, t, 10, 'SA', a.courseId)).objectiveId;
  const sb = (await createObjective(s, t, 10, 'SB', b.courseId)).objectiveId;
  const sc = (await createObjective(s, t, 10, 'SC', b.courseId)).objectiveId;

  const draft = await newReview(t, a.courseId, null, 'Draft');
  await assert.rejects(
    s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [draft, [sa, sb]]),
    /isn't in this practice's class/,
  );
  await s.as(t, 'select public.share_skill($1, $2, null)', [sb, a.courseId]);
  await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [draft, [sa, sb]]);

  const review = await createPublishedReview(s, t, [sa], 'R', a.courseId);
  await assert.rejects(
    createAssignment(s, t, { reviewId: review, classId: b.periods[0].id, mode: 'formative' }),
    /only be assigned to periods of its own class/,
  );
  const assignment = await createAssignment(s, t, { reviewId: review, classId: a.periods[0].id, mode: 'formative' });
  await assert.rejects(
    s.as(t, 'select public.add_assignment_objectives($1, $2::uuid[])', [assignment, [sc]]),
    /isn't in this period's class/,
  );
  await s.as(t, 'select public.add_assignment_objectives($1, $2::uuid[])', [assignment, [sb]]);

  // Which practice an assignment belongs to never changes.
  const otherReview = await createPublishedReview(s, t, [sa], 'R2', a.courseId);
  await assert.rejects(
    s.owner('update public.assignments set review_id = $1 where id = $2', [otherReview, assignment]),
    /review_id cannot be changed/,
  );
  // Every practice has its place in a class.
  await assert.rejects(
    s.owner(`insert into public.reviews (teacher_id, title) values ($1, 'Nowhere')`, [t]),
    /isn't in a class/,
  );
});

// ---------------------------------------------------------------------------
// Sharing and copying

test('share_skill and unshare_skill: refusals, and Stop sharing only once that class\'s practice doesn\'t use it', async () => {
  const t = await createTeacher(s, admin);
  const a = (await createCourse(s, t, 'Chem')).courseId;
  const b = (await createCourse(s, t, 'Honors')).courseId;
  const sa = (await createObjective(s, t, 10, 'SA', a)).objectiveId;
  const sb = (await createObjective(s, t, 10, 'SB', b)).objectiveId;
  const share = (skill, course) => s.as(t, 'select public.share_skill($1, $2, null)', [skill, course]);
  const unshare = (skill, course) => s.as(t, 'select public.unshare_skill($1, $2)', [skill, course]);

  await assert.rejects(share(sb, b), /already belongs to that class/);
  await share(sb, a);
  await assert.rejects(share(sb, a), /already shared with that class/);
  const archived = await newSkill(t, b, null, 'Old');
  await s.as(t, 'select public.archive_objective($1)', [archived]);
  await assert.rejects(share(archived, a), /archived skills can't be shared/);

  const t2 = await createTeacher(s, admin);
  const theirs = (await createCourse(s, t2, 'Theirs')).courseId;
  await assert.rejects(share(sb, theirs), DENIED);
  await assert.rejects(s.as(t2, 'select public.share_skill($1, $2, null)', [sb, theirs]), DENIED);

  const draft = await newReview(t, a, null, 'Draft');
  await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [draft, [sa, sb]]);
  await assert.rejects(unshare(sb, a), /practice in that class uses this skill/);
  await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [draft, [sa]]);
  await unshare(sb, a);
  await assert.rejects(unshare(sb, a), /isn't shared with that class/);
  assert.deepEqual(await s.owner('select * from public.course_shared_skills where objective_id = $1', [sb]), []);
});

test('copy_skill: a separate skill with the active and draft questions, not the archived ones', async () => {
  const t = await createTeacher(s, admin);
  const a = (await createCourse(s, t, 'Chem')).courseId;
  const b = (await createCourse(s, t, 'Honors')).courseId;
  const unitB = await newUnit(t, b, 'Unit 1');
  const { objectiveId: src, questionIds } = await createObjective(s, t, 10, 'Moles', a);
  await s.as(t, 'select public.archive_question($1)', [questionIds[0]]);
  await s.as(
    t,
    `select public.create_question($1, 'Draft one', array['x', 'y', 'z'], 3, 'Because z', false)`,
    [src],
  );

  const { id: copy } = await one(t, 'select public.copy_skill($1, $2, $3) as id', [src, b, unitB]);
  const [lo] = await s.owner('select title, course_id, unit_id, copied_from_id from public.learning_objectives where id = $1', [copy]);
  assert.deepEqual(lo, { title: 'Moles', course_id: b, unit_id: unitB, copied_from_id: src });

  const questions = (id) =>
    s.owner(
      `select q.id, q.prompt, q.status, q.shuffle_choices, q.copied_from_id, q.first_issued_at,
              (select array_agg(ch.body order by ch.position) from public.question_choices ch where ch.question_id = q.id) as choices,
              (select ch.position from public.question_answer_keys k join public.question_choices ch on ch.id = k.correct_choice_id
                where k.question_id = q.id) as correct,
              (select k.explanation from public.question_answer_keys k where k.question_id = q.id) as explanation
         from public.questions q where q.objective_id = $1 and q.status <> 'archived' order by q.prompt`,
      [id],
    );
  const original = await questions(src);
  const copied = await questions(copy);
  assert.equal(copied.length, 10);
  assert.equal(copied.filter((q) => q.status === 'active').length, 9);
  assert.equal(copied.filter((q) => q.status === 'draft').length, 1);
  assert.deepEqual(
    copied.map((q) => [q.prompt, q.status, q.shuffle_choices, q.choices, q.correct, q.explanation, q.copied_from_id, q.first_issued_at]),
    original.map((q) => [q.prompt, q.status, q.shuffle_choices, q.choices, q.correct, q.explanation, q.id, null]),
  );

  // From here on they're independent.
  await s.as(t, `select public.update_objective($1, null, 'Moles (Honors)', null)`, [copy]);
  assert.equal((await s.owner('select title from public.learning_objectives where id = $1', [src]))[0].title, 'Moles');

  const t2 = await createTeacher(s, admin);
  await assert.rejects(s.as(t2, 'select public.copy_skill($1, $2, null)', [src, b]), DENIED);
});

// ---------------------------------------------------------------------------
// Merging classes moves their content

test('merge_courses moves units, practice and skills; a skill shared between the two becomes a plain one', async () => {
  const t = await createTeacher(s, admin);
  const into = (await createCourse(s, t, 'Chem', ['P1'])).courseId;
  const from = (await createCourse(s, t, 'Chem B', ['P2'])).courseId;
  const third = (await createCourse(s, t, 'Bio', ['P9'])).courseId;
  const i1 = await newUnit(t, into, 'I1');
  const f1 = await newUnit(t, from, 'F1');
  await newUnit(t, from, 'F2');
  await s.as(t, 'select public.set_current_unit($1, $2)', [from, f1]);
  await newReview(t, into, null, 'IX');
  await newReview(t, from, f1, 'FX');
  await newReview(t, from, null, 'FY');
  const fs = await newSkill(t, from, f1, 'fs');
  const fromHome = await newSkill(t, from, null, 'fromHome');
  const intoHome = await newSkill(t, into, null, 'intoHome');
  const os = await newSkill(t, third, null, 'os');
  await s.as(t, 'select public.share_skill($1, $2, $3)', [fromHome, into, i1]);
  await s.as(t, 'select public.share_skill($1, $2, null)', [intoHome, from]);
  await s.as(t, 'select public.share_skill($1, $2, null)', [os, from]);

  await s.as(t, 'select public.merge_courses($1, $2)', [from, into]);

  const units = await s.owner('select title, position from public.units where course_id = $1 order by position', [into]);
  assert.deepEqual(units.map((u) => `${u.position}:${u.title}`), ['1:I1', '2:F1', '3:F2']);
  assert.deepEqual(await activityTitles(into, null), ['IX', 'FY']);
  assert.deepEqual(await activityTitles(into, f1), ['FX']);
  const home = async (id) => (await s.owner('select course_id from public.learning_objectives where id = $1', [id]))[0].course_id;
  assert.equal(await home(fs), into);
  assert.equal(await home(fromHome), into);
  const shares = await s.owner('select course_id, objective_id from public.course_shared_skills where teacher_id = $1', [t]);
  assert.deepEqual(shares, [{ course_id: into, objective_id: os }]);
  assert.deepEqual(await skillTitles(into, null), ['intoHome', 'fromHome', 'os']);
  const [fromRow] = await s.owner('select current_unit_id, archived_at from public.courses where id = $1', [from]);
  assert.equal(fromRow.current_unit_id, null);
  assert.ok(fromRow.archived_at);
});

// ---------------------------------------------------------------------------
// Statistics: current school year only, archived periods left out

test('skill statistics count only this school year\'s open periods, per period and for the whole class', async () => {
  const t = await createTeacher(s, admin);
  const year = await currentYear();
  const course = await createCourse(s, t, 'Chem', ['P1', 'P2'], year);
  const old = await createCourse(s, t, 'Chem', ['P1'], '2020-21');
  const { objectiveId: skill } = await createObjective(s, t, 10, 'Moles', course.courseId);
  const { objectiveId: oldSkill } = await createObjective(s, t, 10, 'Old moles', old.courseId);
  const review = await createPublishedReview(s, t, [skill], 'R', course.courseId);
  const oldReview = await createPublishedReview(s, t, [oldSkill], 'R', old.courseId);
  const [p1, p2] = course.periods;
  const a1 = await createAssignment(s, t, { reviewId: review, classId: p1.id, mode: 'formative' });
  const a2 = await createAssignment(s, t, { reviewId: review, classId: p2.id, mode: 'formative' });
  const a9 = await createAssignment(s, t, { reviewId: oldReview, classId: old.periods[0].id, mode: 'formative' });

  const st1 = await enrollStudent(s, p1.code, 'st1');
  const st2 = await enrollStudent(s, p1.code, 'st2');
  const st3 = await enrollStudent(s, p2.code, 'st3');
  const st9 = await enrollStudent(s, old.periods[0].code, 'st9');
  await practice(s, st1, a1, 10, true);
  await practice(s, st2, a1, 10, false);
  await practice(s, st3, a2, 5, true);
  await practice(s, st9, a9, 10, true);

  const totals = async (courseId) =>
    s.as(
      t,
      `select class_id, sum(answers)::int as answers, sum(correct)::int as correct,
              sum(top_wrong_picks)::int as wrong_picks
         from public.skill_question_stats where course_id = $1 group by class_id`,
      [courseId],
    );
  const byClass = (rows) => Object.fromEntries(rows.map((r) => [r.class_id ?? 'class', r]));
  let stats = byClass(await totals(course.courseId));
  assert.deepEqual(stats.class, { class_id: null, answers: 25, correct: 15, wrong_picks: 10 });
  assert.equal(stats[p1.id].answers, 20);
  assert.equal(stats[p2.id].answers, 5);
  assert.deepEqual(await totals(old.courseId), [], 'another school year is not counted');
  const [top] = await s.as(
    t,
    `select ch.body from public.skill_question_stats x join public.question_choices ch on ch.id = x.top_wrong_choice_id
      where x.course_id = $1 and x.class_id is null and x.top_wrong_picks > 0 limit 1`,
    [course.courseId],
  );
  assert.equal(top.body, 'Wrong 1');

  const proficiency = async () =>
    byClass(await s.as(
      t,
      `select class_id, active_students, proficient_students from public.skill_proficiency_by_period
        where course_id = $1 and objective_id = $2`,
      [course.courseId, skill],
    ));
  let prof = await proficiency();
  assert.deepEqual(prof.class, { class_id: null, active_students: 3, proficient_students: 1 });
  assert.deepEqual(prof[p1.id], { class_id: p1.id, active_students: 2, proficient_students: 1 });
  assert.deepEqual(prof[p2.id], { class_id: p2.id, active_students: 1, proficient_students: 0 });

  // An archived period drops out.
  await s.as(t, 'select public.archive_class($1)', [p2.id]);
  stats = byClass(await totals(course.courseId));
  assert.equal(stats.class.answers, 20);
  assert.equal(stats[p2.id], undefined);
  prof = await proficiency();
  assert.deepEqual(prof.class, { class_id: null, active_students: 2, proficient_students: 1 });

  // Nobody else sees any of it.
  const t2 = await createTeacher(s, admin);
  for (const uid of [t2, st1]) {
    assert.deepEqual(await s.as(uid, 'select * from public.skill_question_stats'), []);
    assert.deepEqual(await s.as(uid, 'select * from public.skill_proficiency_by_period'), []);
  }
});

test('teachers read only their own units, activities and shared skills; students read none', async () => {
  const t = await createTeacher(s, admin);
  const a = await createCourse(s, t, 'Chem');
  const b = (await createCourse(s, t, 'Bio')).courseId;
  await newUnit(t, a.courseId, 'Unit 1');
  await newReview(t, a.courseId, null, 'R');
  await s.as(t, 'select public.share_skill($1, $2, null)', [await newSkill(t, b, null, 'S'), a.courseId]);
  const student = await enrollStudent(s, a.periods[0].code);
  const t2 = await createTeacher(s, admin);
  for (const table of ['units', 'activities', 'course_shared_skills']) {
    assert.equal((await s.as(t, `select count(*)::int as n from public.${table}`))[0].n, 1, table);
    assert.equal((await s.as(t2, `select count(*)::int as n from public.${table}`))[0].n, 0, table);
    assert.equal((await s.as(student, `select count(*)::int as n from public.${table}`))[0].n, 0, table);
    await assert.rejects(s.as(t, `delete from public.${table}`), /permission denied/);
  }
});

// ---------------------------------------------------------------------------
// The backfill

test('backfill: practice goes to its class and is split across classes; skills go home and are shared', async () => {
  const t = await createTeacher(s, admin);
  const a = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const b = await createCourse(s, t, 'Honors', ['P3']);
  const s1 = (await createObjective(s, t, 10, 'S1', a.courseId)).objectiveId;
  const s2 = (await createObjective(s, t, 10, 'S2', a.courseId)).objectiveId;
  const s3 = (await createObjective(s, t, 10, 'S3', b.courseId)).objectiveId;
  const s4 = (await createObjective(s, t, 0, 'S4', b.courseId)).objectiveId;   // unused
  const r1 = await createPublishedReview(s, t, [s1, s2], 'R1', a.courseId);
  const r4 = await createPublishedReview(s, t, [s1], 'R4', a.courseId);
  const r2 = await createPublishedReview(s, t, [s3], 'R2', b.courseId);
  for (const p of a.periods) await createAssignment(s, t, { reviewId: r1, classId: p.id, mode: 'formative' });
  await createAssignment(s, t, { reviewId: r4, classId: a.periods[0].id, mode: 'formative' });
  await createAssignment(s, t, { reviewId: r2, classId: b.periods[0].id, mode: 'formative' });
  const r3 = await newReview(t, a.courseId, null, 'R3');                        // unassigned
  await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [r3, [s2]]);
  const u = await createTeacher(s, admin);
  const { id: lone } = await one(u, `select public.create_objective(null, 'Lone', null) as id`);

  await s.begin();
  try {
    // Back to the state before the migration. The guards that rewinding would
    // trip are off for this transaction only (it's rolled back). ALTER TABLE
    // must come before any row changes.
    await s.query('alter table public.learning_objectives alter column course_id drop not null');
    await s.query('alter table public.assignments disable trigger assignments_same_class');
    await s.query('alter table public.assignment_objectives disable trigger assignment_objectives_same_class');
    await s.query('alter table public.courses disable trigger courses_no_delete');
    // R1 was also assigned in Honors, which used to be allowed.
    const [{ id: cross }] = await s.query(
      `insert into public.assignments (teacher_id, review_id, class_id, mode, opens_at, questions_per_attempt)
       values ($1, $2, $3, 'formative', now() - interval '1 hour', 10) returning id`,
      [t, r1, b.periods[0].id],
    );
    await s.query(
      `insert into public.assignment_objectives (assignment_id, objective_id, teacher_id, position)
       select $1, ro.objective_id, ro.teacher_id, ro.position from public.review_objectives ro where ro.review_id = $2`,
      [cross, r1],
    );
    const teachers = [t, u];
    await s.query('delete from public.course_shared_skills where teacher_id = any($1::uuid[])', [teachers]);
    await s.query('delete from public.activities where teacher_id = any($1::uuid[])', [teachers]);
    await s.query(
      'update public.learning_objectives set course_id = null, unit_id = null, position = 1 where teacher_id = any($1::uuid[])',
      [teachers],
    );
    await s.query('delete from public.courses where teacher_id = $1', [u]);

    await s.query('select private.place_existing_content()');
    await s.query('set constraints all immediate');

    const courseOf = async (review) =>
      (await s.query('select course_id from public.activities where review_id = $1', [review]))[0].course_id;
    assert.equal(await courseOf(r1), a.courseId, 'most of its periods are in Chem');
    assert.equal(await courseOf(r4), a.courseId);
    assert.equal(await courseOf(r2), b.courseId);
    assert.equal(await courseOf(r3), a.courseId, 'unassigned: the class with the most periods');

    // R1's copy in Honors, with its skills; the Honors assignment points to it.
    const copies = await s.query(
      `select r.id, r.status from public.reviews r join public.activities x on x.review_id = r.id
        where x.course_id = $1 and r.title = 'R1'`,
      [b.courseId],
    );
    assert.equal(copies.length, 1);
    const copy = copies[0];
    assert.notEqual(copy.id, r1);
    assert.equal(copy.status, 'published');
    assert.deepEqual(
      (await s.query('select objective_id from public.review_objectives where review_id = $1 order by position', [copy.id]))
        .map((x) => x.objective_id),
      [s1, s2],
    );
    assert.equal((await s.query('select review_id from public.assignments where id = $1', [cross]))[0].review_id, copy.id);
    assert.equal((await s.query('select count(*)::int as n from public.assignments where review_id = $1', [r1]))[0].n, 2, 'the Chem periods keep R1');
    const [{ n: unplaced }] = await s.query(
      `select count(*)::int as n from public.reviews r where r.teacher_id = $1
          and (select count(*) from public.activities x where x.review_id = r.id) <> 1`,
      [t],
    );
    assert.equal(unplaced, 0, 'every practice is in exactly one class');

    const home = async (id) => (await s.query('select course_id from public.learning_objectives where id = $1', [id]))[0].course_id;
    assert.equal(await home(s1), a.courseId);
    assert.equal(await home(s2), a.courseId);
    assert.equal(await home(s3), b.courseId);
    assert.equal(await home(s4), a.courseId, 'unused: the class with the most periods');
    const shares = await s.query(
      'select objective_id from public.course_shared_skills where teacher_id = $1 and course_id = $2 order by position',
      [t, b.courseId],
    );
    assert.deepEqual(shares.map((x) => x.objective_id).sort(), [s1, s2].sort());
    assert.equal((await s.query('select count(*)::int as n from public.course_shared_skills where teacher_id = $1', [t]))[0].n, 2);

    // No unit, in title order.
    const titles = async (courseId) =>
      (await s.query(
        `select r.title from public.activities a join public.reviews r on r.id = a.review_id
          where a.course_id = $1 and a.unit_id is null order by a.position`,
        [courseId],
      )).map((x) => x.title);
    assert.deepEqual(await titles(a.courseId), ['R1', 'R3', 'R4']);
    assert.deepEqual(await titles(b.courseId), ['R2', 'R1']);
    const skillOrder = (
      await s.query(
        `select lo.title from public.learning_objectives lo where lo.course_id = $1 and lo.unit_id is null
         union all
         select lo.title from public.course_shared_skills x join public.learning_objectives lo on lo.id = x.objective_id
          where x.course_id = $1 and x.unit_id is null`,
        [b.courseId],
      )
    ).length;
    assert.equal(skillOrder, 3);

    // A teacher with skills and no class gets "My class".
    const [mine] = await s.query(
      `select co.name from public.learning_objectives lo join public.courses co on co.id = lo.course_id where lo.id = $1`,
      [lone],
    );
    assert.equal(mine.name, 'My class');

    // Running it again changes nothing.
    const snapshot = () =>
      s.query(
        `select (select count(*) from public.reviews)::int as reviews,
                (select count(*) from public.activities)::int as activities,
                (select count(*) from public.courses)::int as courses,
                (select count(*) from public.course_shared_skills)::int as shares,
                (select string_agg(id || ':' || position, ',' order by id) from public.activities where teacher_id = $1) as places`,
        [t],
      );
    const first = await snapshot();
    await s.query('select private.place_existing_content()');
    assert.deepEqual(await snapshot(), first);
  } finally {
    await s.rollback();
  }
});
