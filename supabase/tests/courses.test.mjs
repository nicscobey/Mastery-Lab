// Migration 21: classes above periods (docs/navigation-redesign-tech.md, phase 1).
// On screen a `courses` row is a "class" and a `classes` row is a "period".
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

const MIGRATION = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../migrations/20261207120000_mastery_lab_courses.sql',
);

let s;
let admin;
before(async () => {
  s = await Session.open('courses');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const makeClass = async (uid, sql, params = []) => (await asClassMaker(s, uid, sql, params))[0];
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || e.message === message));
const currentYear = async () => (await s.owner('select private.current_school_year() as y'))[0].y;

const createCourse = async (uid, name, labels, year = '2026-27', subject = 'chemistry') =>
  (await makeClass(uid, 'select public.create_course($1, $2, $3, $4::text[]) as id', [name, subject, year, labels])).id;
const periodsOf = (courseId) =>
  s.owner(
    `select c.id, c.name, c.section, c.school_year, c.archived_at is not null as archived,
            exists (select 1 from public.class_join_codes j where j.class_id = c.id) as has_code
       from public.classes c where c.course_id = $1 order by c.section`,
    [courseId],
  );
const course = async (id) => (await s.owner('select * from public.courses where id = $1', [id]))[0];

test('the test database is UTF-8, like the real ones (else a long dash is three bytes)', async () => {
  const [{ encoding }] = await s.owner('select pg_encoding_to_char(encoding) as encoding from pg_database where datname = current_database()');
  assert.equal(encoding, 'UTF8');
});

test('school years: every accepted spelling becomes "2026-27"; anything else is null', async () => {
  const cases = [
    ['2026-27', '2026-27'], ['26-27', '2026-27'], ['2026-2027', '2026-27'], ['2026/27', '2026-27'],
    ['26/27', '2026-27'], ['2026–27', '2026-27'], ['2026—27', '2026-27'], [' 2026 - 27 ', '2026-27'],
    ['2099-00', '2099-00'], ['99-00', '2099-00'],
    ['2026-28', null], ['2026', null], ['26', null], ['2026-26', null], ['abc', null], ['', null],
    [null, null], ['1999-00', null], ['2026-027', null],
  ];
  for (const [input, expected] of cases) {
    const { y } = await one(null, 'select private.normalize_school_year($1) as y', [input]);
    assert.equal(y, expected, `normalize(${JSON.stringify(input)})`);
  }
});

test('a school year starts July 1', async () => {
  for (const [date, expected] of [
    ['2026-06-30', '2025-26'], ['2026-07-01', '2026-27'], ['2026-12-06', '2026-27'],
    ['2027-01-15', '2026-27'], ['2099-08-01', '2099-00'],
  ]) {
    const { y } = await one(null, 'select private.school_year_for($1::date) as y', [date]);
    assert.equal(y, expected, date);
  }
});

test('backfill (the migration\'s own SQL): same name and school year = one class; archived only if every period is', async () => {
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const start = sql.indexOf('-- One class per (teacher, name key, school year).');
  const end = sql.indexOf('alter table public.classes alter column course_id set not null;');
  assert.ok(start > 0 && end > start, 'backfill statement found in the migration');
  const backfill = sql.slice(start, end);

  const a = await createTeacher(s, admin);
  const b = await createTeacher(s, admin);
  const now = await currentYear();
  await s.begin();
  try {
    // Periods as they were before the migration: no class yet.
    await s.query('alter table public.classes alter column course_id drop not null');
    const add = async (teacher, name, section, year, archived = false) =>
      (await s.query(
        `insert into public.classes (teacher_id, name, section, school_year, archived_at, created_at)
         values ($1, $2, $3, $4, case when $5 then now() end, clock_timestamp()) returning id`,
        [teacher, name, section, year, archived],
      ))[0].id;
    const p = {
      chem1: await add(a, 'Chemistry', 'Period 1', '26-27'),
      chem2: await add(a, '  chemistry ', 'Period 2', '2026-2027'),
      chem3: await add(a, 'CHEMISTRY', 'Period 3', '2026-27', true),
      chemOld: await add(a, 'Chemistry', 'Period 1', '2025-26'),
      chemP4: await add(a, 'Chem P4', null, '2026-27'),
      noYear: await add(a, 'Physics', 'Period 5', null),
      badYear: await add(a, 'Physics', 'Period 6', 'next year'),
      bio1: await add(a, 'Biology', 'Period 1', '2026-27', true),
      bio2: await add(a, 'Biology', 'Period 2', '2026-27', true),
      otherTeacher: await add(b, 'Chemistry', 'Period 1', '2026-27'),
    };
    await s.query(backfill);
    // Running it again changes nothing.
    const [{ n: before }] = await s.query('select count(*)::int as n from public.courses');
    await s.query(backfill);
    const [{ n: afterAgain }] = await s.query('select count(*)::int as n from public.courses');
    assert.equal(afterAgain, before);

    const rows = await s.query(
      `select c.id, c.school_year as period_year, co.id as course, co.name, co.school_year, co.subject,
              co.archived_at is not null as archived, co.teacher_id
         from public.classes c join public.courses co on co.id = c.course_id
        where c.id = any($1::uuid[])`,
      [Object.values(p)],
    );
    const by = Object.fromEntries(Object.entries(p).map(([k, id]) => [k, rows.find((r) => r.id === id)]));
    assert.equal(rows.length, Object.keys(p).length, 'every period has a class');

    assert.equal(by.chem1.course, by.chem2.course);
    assert.equal(by.chem1.course, by.chem3.course);
    assert.equal(by.chem1.name, 'Chemistry', 'the earliest period names the class');
    assert.equal(by.chem1.school_year, '2026-27');
    assert.equal(by.chem1.period_year, '2026-27', '"26-27" is stored normalized on the period too');
    assert.equal(by.chem1.subject, 'chemistry');
    assert.equal(by.chem1.archived, false, 'one archived period doesn\'t archive the class');
    assert.notEqual(by.chemOld.course, by.chem1.course, 'another school year is another class');
    assert.notEqual(by.chemP4.course, by.chem1.course, 'a different name is another class');
    assert.equal(by.noYear.course, by.badYear.course, 'missing and unreadable years both mean the current one');
    assert.equal(by.noYear.school_year, now);
    assert.equal(by.bio1.course, by.bio2.course);
    assert.equal(by.bio1.archived, true, 'every period archived: the class is archived');
    assert.notEqual(by.otherTeacher.course, by.chem1.course, 'never across teachers');
    assert.equal(by.otherTeacher.teacher_id, b);
  } finally {
    await s.rollback();
  }
});

test('create_course: the class, its periods and a join code each', async () => {
  const t = await createTeacher(s, admin);
  const id = await createCourse(t, ' Honors Chemistry ', [' Period 2 ', 'Period 3', '', 'Period 5'], '26-27');
  const c = await course(id);
  assert.equal(c.name, 'Honors Chemistry');
  assert.equal(c.school_year, '2026-27');
  assert.equal(c.subject, 'chemistry');
  assert.equal(c.archived_at, null);
  const periods = await periodsOf(id);
  assert.deepEqual(periods.map((p) => p.section), ['Period 2', 'Period 3', 'Period 5'], 'trimmed; blanks ignored');
  assert.ok(periods.every((p) => p.has_code && p.name === 'Honors Chemistry' && p.school_year === '2026-27'));

  const blankYear = await createCourse(t, 'Physics', ['Period 1'], '', 'physics');
  assert.equal((await course(blankYear)).school_year, await currentYear(), 'blank year = the current one');
  assert.equal((await course(blankYear)).subject, 'physics');
});

test('create_course: refuses bad input', async () => {
  const t = await createTeacher(s, admin);
  await rejects(createCourse(t, 'Chem', []), '22023', 'mastery_lab: a class needs 1 to 20 periods');
  await rejects(createCourse(t, 'Chem', ['', '  ']), '22023');
  await rejects(createCourse(t, 'Chem', Array.from({ length: 21 }, (_, i) => `P${i}`)), '22023');
  await rejects(createCourse(t, 'Chem', ['Period 1', ' period 1 ']), '22023', 'mastery_lab: each period needs a different name');
  await rejects(createCourse(t, 'Chem', ['x'.repeat(61)]), '22023');
  await rejects(createCourse(t, 'Chem', ['P1'], '2026-28'), '22023', 'mastery_lab: enter the school year like 2026-27');
  await rejects(createCourse(t, 'Chem', ['P1'], '2026-27', 'alchemy'), '23514');
  await rejects(createCourse(t, '  ', ['P1']), '23514');
  const student = await createUser(s, 'student');
  await rejects(createCourse(student, 'Chem', ['P1']), '42501');
});

test('every subject in the list is accepted', async () => {
  const t = await createTeacher(s, admin);
  for (const subject of ['chemistry', 'biology', 'physics', 'earth-science', 'math', 'computer-science', 'other']) {
    const id = await createCourse(t, `Class ${subject}`, ['P1'], '2026-27', subject);
    assert.equal((await course(id)).subject, subject);
  }
});

test('teachers see only their own classes; their students read them too (phase 6); others see none', async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const id = await createCourse(t, 'Chemistry', ['Period 1']);
  const [{ code }] = await s.owner(
    'select j.code from public.class_join_codes j join public.classes c on c.id = j.class_id where c.course_id = $1',
    [id],
  );
  const student = await enrollStudent(s, code);
  const read = (uid) => s.as(uid, 'select id from public.courses where id = $1', [id]);
  assert.equal((await read(t)).length, 1);
  assert.equal((await read(other)).length, 0);
  assert.equal((await read(student)).length, 1); // migration 6; student-pages.test.mjs covers the rest
  await rejects(s.as(student, `update public.courses set name = 'x' where id = $1`, [id]), '42501');
  await rejects(s.as(t, `update public.courses set name = 'x' where id = $1`, [id]), '42501');
  await rejects(s.as(t, 'delete from public.courses where id = $1', [id]), '42501');
  // The class summary view carries the class.
  const [row] = await s.as(t, 'select course_id from public.class_progress_summary where course_id = $1 limit 1', [id]);
  assert.equal(row.course_id, id);
});

test('create_class joins the class with the same name and school year, or makes one', async () => {
  const t = await createTeacher(s, admin);
  const chem = await createCourse(t, 'Chemistry', ['Period 1']);
  const { id: p2 } = await makeClass(t, `select public.create_class(' chemistry ', 'Period 2', '26-27') as id`);
  const [joined] = await s.owner('select course_id, name, school_year from public.classes where id = $1', [p2]);
  assert.equal(joined.course_id, chem);
  assert.equal(joined.name, 'Chemistry', 'takes the class\'s name');
  assert.equal(joined.school_year, '2026-27');

  const { id: phys } = await makeClass(t, `select public.create_class('Physics', 'Period 4', null) as id`);
  const [made] = await s.owner(
    'select co.name, co.school_year from public.classes c join public.courses co on co.id = c.course_id where c.id = $1',
    [phys],
  );
  assert.equal(made.name, 'Physics');
  assert.equal(made.school_year, await currentYear());
});

test('update_course renames the class and its periods; update_class can\'t move a period out', async () => {
  const t = await createTeacher(s, admin);
  const id = await createCourse(t, 'Chemistry', ['Period 1', 'Period 2']);
  await rejects(s.as(t, `select public.update_course($1, 'Honors Chemistry', 'chemistry', '27-28')`, [id]), '42501');
  await makeClass(t, `select public.update_course($1, 'Honors Chemistry', 'chemistry', '27-28') as id`, [id]);
  assert.equal((await course(id)).name, 'Honors Chemistry');
  assert.equal((await course(id)).school_year, '2027-28');
  assert.ok((await periodsOf(id)).every((p) => p.name === 'Honors Chemistry' && p.school_year === '2027-28'));

  const [p1] = await periodsOf(id);
  await s.as(t, `select public.update_class($1, 'honors chemistry', 'Period 1A', '2027-28')`, [p1.id]);
  assert.equal((await periodsOf(id))[0].section, 'Period 1A');
  await rejects(
    s.as(t, `select public.update_class($1, 'Biology', 'Period 1A', '2027-28')`, [p1.id]),
    '22023',
    'mastery_lab: rename the class or change its school year from My Classes',
  );
  await rejects(s.as(t, `select public.update_class($1, 'Honors Chemistry', 'Period 1A', '2026-27')`, [p1.id]), '22023');

  await s.as(t, `select public.update_period($1, ' Period 7 ')`, [p1.id]);
  assert.deepEqual((await periodsOf(id)).map((p) => p.section), ['Period 2', 'Period 7']);

  const other = await createTeacher(s, admin);
  await rejects(s.as(other, `select public.update_course($1, 'x', 'chemistry', '2027-28')`, [id]), '42501');
  await rejects(s.as(other, `select public.update_period($1, 'x')`, [p1.id]), '42501');
  await rejects(s.as(t, `select public.update_course($1, 'x', 'chemistry', 'soon')`, [id]), '22023');
});

test('merge_courses moves every period and archives the empty class', async () => {
  const t = await createTeacher(s, admin);
  const into = await createCourse(t, 'Chemistry', ['Period 1', 'Period 2']);
  const from = await createCourse(t, 'Chem', ['Period 4', 'Period 5']);
  await s.as(t, 'select public.merge_courses($1, $2)', [from, into]);
  const periods = await periodsOf(into);
  assert.deepEqual(periods.map((p) => p.section), ['Period 1', 'Period 2', 'Period 4', 'Period 5']);
  assert.ok(periods.every((p) => p.name === 'Chemistry'), 'moved periods take the class name');
  assert.equal((await periodsOf(from)).length, 0);
  assert.notEqual((await course(from)).archived_at, null, 'the empty class is archived');
  assert.equal((await course(into)).archived_at, null);
});

test('merge_courses refuses: same class, another teacher\'s class, different school years', async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const a = await createCourse(t, 'Chemistry', ['Period 1']);
  const b = await createCourse(t, 'Chemistry', ['Period 2'], '2025-26');
  const theirs = await createCourse(other, 'Chemistry', ['Period 3']);
  await rejects(s.as(t, 'select public.merge_courses($1, $1)', [a]), '22023');
  await rejects(s.as(t, 'select public.merge_courses($1, $2)', [theirs, a]), '42501');
  await rejects(s.as(t, 'select public.merge_courses($1, $2)', [a, theirs]), '42501');
  await rejects(
    s.as(t, 'select public.merge_courses($1, $2)', [b, a]),
    '22023',
    'mastery_lab: classes from different school years can\'t be merged',
  );
  assert.equal((await periodsOf(a)).length, 1);
});

test('merge_courses refuses when both classes have a period with the same name, and names it', async () => {
  const t = await createTeacher(s, admin);
  const into = await createCourse(t, 'Chemistry', ['Period 1', 'Period 2']);
  const from = await createCourse(t, 'Chem', [' period 1 ', 'Period 6']);
  await rejects(
    s.as(t, 'select public.merge_courses($1, $2)', [from, into]),
    '22023',
    'mastery_lab: Both classes have a period called "period 1". Rename one first',
  );
  assert.equal((await periodsOf(from)).length, 2, 'nothing moved');

  // Renaming one first lets the merge through.
  const [clash] = (await periodsOf(from)).filter((p) => p.section === 'period 1');
  await s.as(t, `select public.update_period($1, 'Period 1B')`, [clash.id]);
  await s.as(t, 'select public.merge_courses($1, $2)', [from, into]);
  assert.equal((await periodsOf(into)).length, 4);
});

test('a class is archived exactly when all of its periods are', async () => {
  const t = await createTeacher(s, admin);
  const id = await createCourse(t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1, p2] = await periodsOf(id);
  await s.as(t, 'select public.archive_class($1)', [p1.id]);
  assert.equal((await course(id)).archived_at, null);
  await s.as(t, 'select public.archive_class($1)', [p2.id]);
  assert.notEqual((await course(id)).archived_at, null);
  await s.as(t, 'select public.unarchive_class($1)', [p1.id]);
  assert.equal((await course(id)).archived_at, null);
});
