// Save changes (docs/ux-principles.md §5; migration 20270411120000): edits to
// work students can open wait on the teacher's page and go out together, all
// or none; a change from another window is noticed; a question written for an
// open assessment isn't on it (or in practice) until it's saved; and a
// student's open hand-in or reading can tell that it changed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, practice } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('save-changes');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2'];
const rejects = (promise, code, message, detail) =>
  assert.rejects(promise, (e) => {
    assert.equal(e.code, code, e.message);
    if (message) assert.match(e.message, message);
    if (detail) assert.equal(e.detail, detail);
    return true;
  });

const version = async (t, kind, id) => (await one(t, 'select public.open_work_version($1, $2) as v', [kind, id])).v;
const keep = (t, kind, id, edits, v = 'v') => s.as(t, 'select public.keep_unsaved_edits($1, $2, $3::jsonb, $4)', [kind, id, JSON.stringify(edits), v]);
const kept = (t, id) => s.as(t, 'select edits, version from public.unsaved_edits where item_id = $1', [id]);
const save = async (t, kind, id, edits, v = null, anyway = v === null) =>
  (await one(t, 'select public.save_open_work($1, $2, $3::jsonb, $4, $5) as r', [kind, id, JSON.stringify(edits), v, anyway])).r;

// An assessment with two questions, open in Period 1 (dates are left alone here).
async function openTest() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1, p2] = c.periods;
  const { id } = await one(t, 'select public.new_assessment($1, null) as id', [c.courseId]);
  const questions = [];
  for (const q of ['Q1', 'Q2']) {
    questions.push((await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as id', [id, q, CHOICES])).id);
  }
  const { id: aid } = await one(t, 'select public.assign_assessment($1, $2, null, $3, null, $4, null, null, null) as id', [id, p1.id, at(24), 'closed']);
  const student = await enrollStudent(s, p1.code, 'ana');
  return { t, c, p1, p2, id, questions, aid, student };
}
const itemsOf = async (id) => (await s.owner('select question_id, points::float as points from public.assessment_items where assessment_id = $1 order by position', [id]));
const asItems = (ids, points = 1) => ids.map((q) => ({ kind: 'question', question_id: q, points }));

test('kept edits: only their teacher reads or writes them; an empty list clears them', async () => {
  const x = await openTest();
  const other = await createTeacher(s, admin);
  const edits = [{ key: 'title', op: 'settings', value: { title: 'New name' }, lines: [] }];
  await keep(x.t, 'test', x.id, edits, 'abc');
  assert.deepEqual(await kept(x.t, x.id), [{ edits, version: 'abc' }]);
  assert.deepEqual(await kept(other, x.id), []);
  assert.deepEqual(await kept(x.student, x.id), []);
  await rejects(keep(other, 'test', x.id, edits), '42501');
  await rejects(keep(x.student, 'test', x.id, edits), '42501');
  await rejects(keep(x.t, 'practice', x.id, edits), '42501');
  await rejects(keep(x.t, 'test', x.id, { not: 'a list' }), '22023');
  // Nothing about the work itself changed.
  assert.equal((await s.owner('select title from public.assessments where id = $1', [x.id]))[0].title, 'Untitled assessment');
  await keep(x.t, 'test', x.id, [{ ...edits[0], key: 'other' }], 'def');
  assert.equal((await kept(x.t, x.id))[0].version, 'def');
  await keep(x.t, 'test', x.id, []);
  assert.deepEqual(await kept(x.t, x.id), []);
});

test('Save changes: every edit goes out together, and the kept copy goes', async () => {
  const x = await openTest();
  const v = await version(x.t, 'test', x.id);
  await keep(x.t, 'test', x.id, [{ key: 'title' }], v);
  const r = await save(x.t, 'test', x.id, [
    { op: 'settings', value: { title: 'Moles quiz', calculator: 'basic' } },
    { op: 'items', value: asItems([x.questions[1], x.questions[0]], 3) },
    { op: 'attempts', value: { allowed: null, wait: 'hour' } },
    { op: 'attempt_counts', value: 'latest' },
    { op: 'code', value: 'Mole22' },
    { op: 'category', value: null },
  ], v);
  assert.equal(r.changed, undefined);
  assert.equal(r.version, await version(x.t, 'test', x.id));
  assert.notEqual(r.version, v);
  const [d] = await s.owner('select title, calculator, attempts_allowed, attempt_wait, attempt_counts from public.assessments where id = $1', [x.id]);
  assert.deepEqual(d, { title: 'Moles quiz', calculator: 'basic', attempts_allowed: null, attempt_wait: 'hour', attempt_counts: 'latest' });
  assert.deepEqual(await itemsOf(x.id), [{ question_id: x.questions[1], points: 3 }, { question_id: x.questions[0], points: 3 }]);
  assert.equal((await s.owner('select code from public.assessment_access_codes where assessment_id = $1', [x.id]))[0].code, 'Mole22');
  assert.deepEqual(await kept(x.t, x.id), []);
});

test('one edit refused: nothing is saved, the edits stay, and the error says which', async () => {
  const x = await openTest();
  await keep(x.t, 'test', x.id, [{ key: 'title' }]);
  await rejects(save(x.t, 'test', x.id, [{ op: 'settings', value: { title: 'Half saved' } }, { op: 'settings', value: { time_limit_minutes: 0 } }]), '22023', null, 'edit 1');
  assert.equal((await s.owner('select title from public.assessments where id = $1', [x.id]))[0].title, 'Untitled assessment');
  assert.equal((await kept(x.t, x.id)).length, 1);
  // A student starts while the questions are being edited: they keep the version they started.
  await s.as(x.student, 'select public.start_assessment_attempt($1, null)', [x.aid]);
  await rejects(
    save(x.t, 'test', x.id, [{ op: 'settings', value: { title: 'Moles quiz' } }, { op: 'items', value: asItems([x.questions[0]]) }]),
    '23514', /students have started/, 'edit 1',
  );
  assert.equal((await itemsOf(x.id)).length, 2);
  // Without that one, the rest saves.
  await save(x.t, 'test', x.id, [{ op: 'settings', value: { title: 'Moles quiz' } }]);
  assert.equal((await s.owner('select title from public.assessments where id = $1', [x.id]))[0].title, 'Moles quiz');
  await rejects(save(x.t, 'test', x.id, []), '22023');
  await rejects(save(x.t, 'test', x.id, [{ op: 'text', value: { html: 'x' } }]), '22023');
  await rejects(save(await createTeacher(s, admin), 'test', x.id, [{ op: 'settings', value: { title: 'Theirs' } }]), '42501');
  await rejects(save(x.student, 'test', x.id, [{ op: 'settings', value: { title: 'Mine' } }]), '42501');
});

test('changed in another window: nothing saves until the teacher says so; dates do not count', async () => {
  const x = await openTest();
  const v = await version(x.t, 'test', x.id);
  const [{ opens_at: opens }] = await s.owner('select opens_at::text as opens_at from public.assessment_assignments where id = $1', [x.aid]);
  await s.as(x.t, 'select public.save_assessment_period($1, $2, $3, null, $4, null, null, null)', [x.aid, opens, at(48), 'closed']);
  assert.equal(await version(x.t, 'test', x.id), v, 'its periods are not part of it');
  await s.as(x.t, 'select public.save_assessment_settings($1, $2::jsonb)', [x.id, JSON.stringify({ calculator: 'scientific' })]);
  const edits = [{ op: 'settings', value: { title: 'Mine' } }];
  assert.deepEqual(await save(x.t, 'test', x.id, edits, v, false), { changed: true });
  assert.equal((await s.owner('select title from public.assessments where id = $1', [x.id]))[0].title, 'Untitled assessment');
  await save(x.t, 'test', x.id, edits, v, true);
  const [d] = await s.owner('select title, calculator from public.assessments where id = $1', [x.id]);
  assert.deepEqual(d, { title: 'Mine', calculator: 'scientific' }, 'the other window\'s change stays');
});

test('a question written for an open assessment: not on it, and out of practice, until saved', async () => {
  const x = await openTest();
  const { objectiveId } = await createObjective(s, x.t, 1, 'Moles', x.c.courseId);
  const held = async (type, args) =>
    (await one(x.t, 'select public.create_held_question($1, $2, $3::jsonb) as id', [x.id, type, JSON.stringify({ p_objective_id: null, p_prompt: 'New one', p_explanation: null, p_points: 2, ...args })])).id;
  const isHeld = async (q) => (await s.owner('select private.question_held($1) as h', [q]))[0].h;
  const own = await held('choice', { p_choices: CHOICES, p_correct_index: 1, p_shuffle_choices: true });
  const skill = await held('choices', { p_objective_id: objectiveId, p_choices: CHOICES, p_correct: [1, 2], p_shuffle_choices: false });
  const number = await held('number', { p_number: { answers: [{ kind: 'percent', written: '0.250', tolerance: '1' }], sig_figs: 3, unit: 'M', unit_aliases: [] } });
  const blanks = await held('blanks', { p_prompt: 'Water is [blank 1].', p_blanks: [{ kind: 'typed', answers: ['wet'], rule: 'exact' }] });
  assert.deepEqual((await itemsOf(x.id)).map((i) => i.question_id), x.questions);
  assert.equal(await isHeld(skill), true, 'waiting: not in practice yet');
  await rejects(held('essay', {}), '22023');
  await rejects(s.as(x.student, "select public.create_held_question($1, 'choice', '{}'::jsonb)", [x.id]), '42501');

  await save(x.t, 'test', x.id, [{ op: 'items', value: asItems([...x.questions, own, skill, number, blanks]) }]);
  assert.deepEqual((await itemsOf(x.id)).map((i) => i.question_id), [...x.questions, own, skill, number, blanks]);
  assert.equal(await isHeld(skill), true, 'on the assessment now: held by the usual rule');

  // Written, then cancelled: an ordinary question of its skill.
  const given = await held('choice', { p_objective_id: objectiveId, p_choices: CHOICES, p_correct_index: 1, p_shuffle_choices: true });
  assert.equal(await isHeld(given), true);
  await keep(x.t, 'test', x.id, []);
  assert.equal(await isHeld(given), false);

  // Once a student has started, there's nothing to add it to.
  await s.as(x.student, 'select public.start_assessment_attempt($1, null)', [x.aid]);
  await rejects(held('choice', { p_choices: CHOICES, p_correct_index: 1, p_shuffle_choices: true }), '23514');
});

test('practice skills: every period follows in one go; a practiced skill stays and its period is named', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const skills = [];
  for (const name of ['A', 'B', 'C']) {
    skills.push((await createObjective(s, t, 10, name, c.courseId)).objectiveId);
  }
  const reviewId = await createPublishedReview(s, t, skills.slice(0, 2), 'Practice', c.courseId);
  const ids = [];
  for (const p of c.periods) {
    ids.push((await one(t, "select public.create_assignment($1, $2, 'formative', $3, null, 10) as id", [reviewId, p.id, at(-1)])).id);
  }
  const student = await enrollStudent(s, c.periods[0].code, 'ana');
  await practice(s, student, ids[0], 1);
  const has = async (id) => (await s.owner('select objective_id from public.assignment_objectives where assignment_id = $1', [id])).map((r) => r.objective_id).sort();
  const r = await save(t, 'practice', reviewId, [{ op: 'settings', value: { title: 'Mole practice' } }, { op: 'skills', value: [skills[2]] }, { op: 'points', value: 12 }]);
  assert.equal(r.kept.length, 1);
  assert.match(r.kept[0], /Period 1/);
  assert.deepEqual(await has(ids[1]), [skills[2]]);
  assert.ok((await has(ids[0])).includes(skills[2]));
  const [a] = await s.owner('select points::float as points from public.activities where review_id = $1', [reviewId]);
  assert.equal(a.points, 12);
});

test('hand-ins, videos, resources and the syllabus save too; a student page can tell it changed', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1']);
  const student = await enrollStudent(s, c.periods[0].code, 'ana');
  const outsider = await createTeacher(s, admin);
  const reading = async (uid, kind, id) => (await one(uid, 'select public.reading_version($1, $2) as v', [kind, id])).v;

  const { id: handIn } = await one(t, "select public.new_hand_in($1, null, null, 'Lab write-up') as id", [c.courseId]);
  await s.as(t, 'select public.assign_hand_in($1, $2, $3, $4, null)', [handIn, c.periods[0].id, at(-1), at(24)]);
  // A student knows it by its id in their period.
  const { id: theirs } = (await s.owner('select id from public.hand_in_assignments where hand_in_id = $1', [handIn]))[0];
  const h1 = await reading(student, 'handin', theirs);
  assert.ok(h1);
  assert.equal(await reading(outsider, 'handin', theirs), null);
  await save(t, 'handin', handIn, [{ op: 'settings', value: { photo_sharpness: 'relaxed' } }, { op: 'release', value: 'manual' }]);
  assert.equal(await reading(student, 'handin', theirs), h1, 'nothing a student reads changed');
  await save(t, 'handin', handIn, [{ op: 'settings', value: { instructions_html: '<p>Show your work.</p>' } }]);
  assert.notEqual(await reading(student, 'handin', theirs), h1);

  const { id: resource } = await one(t, "select public.new_resource($1, null, null, 'Notes') as id", [c.courseId]);
  assert.equal(await reading(student, 'resource', resource), null, 'a draft');
  await s.as(t, 'select public.set_resource_visible($1, true)', [resource]);
  const r1 = await reading(student, 'resource', resource);
  const v = await version(t, 'resource', resource);
  await save(t, 'resource', resource, [{ op: 'text', value: { title: 'Better notes', html: '<p>Read this.</p>', text: 'Read this.' } }, { op: 'pinned', value: true }, { op: 'links', value: [] }], v, false);
  assert.notEqual(await reading(student, 'resource', resource), r1);
  const [saved] = await s.owner('select title, body_text, pinned_at is not null as pinned from public.resources where id = $1', [resource]);
  assert.deepEqual(saved, { title: 'Better notes', body_text: 'Read this.', pinned: true });

  await save(t, 'syllabus', c.courseId, [{ op: 'text', value: { html: '<p>Welcome</p>', text: 'Welcome' } }, { op: 'options', value: { show_units: true } }]);
  assert.equal(await reading(student, 'syllabus', c.courseId), null, 'not shown yet');
  const [y] = await s.owner('select body_html, show_units, show_late, visible from public.course_syllabi where course_id = $1', [c.courseId]);
  assert.deepEqual(y, { body_html: '<p>Welcome</p>', show_units: true, show_late: true, visible: false });

  const { id: video } = await one(t, "select public.new_video($1, null, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Clip', null, 300, null, null) as id", [c.courseId]);
  const { id: q } = await one(t, "select public.add_video_question($1, 'choice', 10, $2::jsonb) as id", [video, JSON.stringify({ prompt: 'Q', choices: ['A', 'B'], correct_index: 1, graded: false })]);
  const { id: video2 } = await one(t, "select public.new_video($1, null, null, 'file', 'https://videos.example.org/two.mp4', null, 'Two', null, 300, null, null) as id", [c.courseId]);
  await save(t, 'video', video, [{ op: 'settings', value: { note: 'Watch it all.' } }, { op: 'question_time', value: { id: q, at: 45 } }]);
  assert.equal((await s.owner('select at_seconds from public.video_questions where id = $1', [q]))[0].at_seconds, 45);
  await rejects(save(t, 'video', video2, [{ op: 'question_time', value: { id: q, at: 50 } }]), '22023', null, 'edit 0');

  // Removing the work takes its waiting edits with it.
  await keep(t, 'resource', resource, [{ key: 'title' }]);
  await s.as(t, 'select public.remove_resource($1)', [resource]);
  assert.deepEqual(await kept(t, resource), []);
});

test('a picture only in kept edits is in use, so the cleanup leaves it', async () => {
  const x = await openTest();
  const file = '0b6f1a52-6d3e-4c55-9a51-7f0f3c1f9d11';
  const inUse = async () => (await s.owner('select private.file_tokens_in_use($1) as t', [[file]])).map((r) => r.t);
  assert.deepEqual(await inUse(), []);
  await keep(x.t, 'test', x.id, [{ key: 'i', op: 'settings', value: { instructions_html: `<p><img data-file="${file}"></p>` }, lines: [] }]);
  assert.deepEqual(await inUse(), [file]);
  await keep(x.t, 'test', x.id, []);
  assert.deepEqual(await inUse(), []);
});
