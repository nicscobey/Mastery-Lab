// Fairer checking of fill in the blanks and number answers
// (docs/review/question-types.md, part 1): the database and the page agree
// on every shared case and on every unit, the new settings are saved, copied
// and checked, and a key from before them works as it did.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from './lib/db.mjs';
import { buildCourse, createAdmin } from './lib/fixtures.mjs';
import { UNITS, unitParts } from '../../lib/units.ts';

const cases = JSON.parse(readFileSync(new URL('../../lib/test/blank-cases.json', import.meta.url), 'utf8'));

let s;
let course;
let skill;
before(async () => {
  s = await Session.open('blank-number-checks');
  course = await buildCourse(s, await createAdmin(s));
  [{ id: skill }] = await s.as(course.teacherId, "select public.create_objective(c.course_id, null, null, 'Checks', null) as id from public.classes c where c.id = $1", [course.classId]);
});
after(async () => {
  await s.close();
});

const rejects = (promise, message) => assert.rejects(promise, (e) => (assert.equal(e.code, '22023', e.message), assert.match(e.message, message), true));
const createBlanks = async (blanks) =>
  (await s.as(course.teacherId, 'select public.create_blanks_question($1, $2, $3::jsonb, null) as q', [skill, blanks.map((_, i) => `[blank ${i + 1}]`).join(' '), JSON.stringify(blanks)]))[0].q;
const keysOf = (q) =>
  s.as(course.teacherId, 'select kind, never, tolerance_kind, tolerance::text from public.question_blank_keys where question_id = $1 order by position', [q]);

test('blanks: the same results as lib/blanks-answer.ts on the shared cases', async () => {
  for (const [text, plain] of cases.numbers) {
    const [r] = await s.owner('select private.blank_number($1) = private.number_value($2) as same, private.blank_number($1) is null as none', [text, plain]);
    assert.equal(plain === null ? r.none : r.same, true, JSON.stringify(text));
  }
  for (const { blank, cases: list } of cases.check) {
    const q = await createBlanks([{ kind: 'typed', ...blank }]);
    for (const [given, right] of list) {
      const [{ is_correct: got }] = await s.owner('select is_correct from private.check_blanks_answer($1, $2::text[])', [q, [given]]);
      assert.equal(got, right, `${JSON.stringify(blank)} ${given}`);
    }
  }
});

test('units: the same table and the same reading as lib/units.ts', async () => {
  const rows = await s.owner('select kind, factor::text, symbols, words from private.unit_table()');
  assert.deepEqual(rows.map((r) => ({ ...r })), UNITS);
  const odd = ['kJ/mol', 'g·cm⁻³', 'mol L-1', 'kilograms per cubic meter', 'm/s^2', 'J/g/K', 'g/', 'wibble', 'KJ', '', 'cm³', 'μg', 'MOLES', 'mol/wibble'];
  for (const u of [...UNITS.flatMap((r) => [...r.symbols, ...r.words]), ...odd]) {
    const [r] = await s.owner('select kind, top::text, bottom::text from private.unit_parts($1)', [u]);
    const page = unitParts(u);
    assert.deepEqual({ ...r }, page ?? { kind: null, top: null, bottom: null }, u);
  }
});

test('blanks: the new settings are saved, tidied and copied; bad ones say what to fix; a key without them is as before', async () => {
  const q = await createBlanks([
    { kind: 'typed', answers: ['sulfate'], rule: 'typo', never: [' sulfite ', 'sulfide', '', 'sulfite'], tolerance_kind: 'percent', tolerance: '1' },
    { kind: 'typed', answers: ['2.66'], tolerance_kind: 'percent', tolerance: '1.5', never: ['3'] },
    { kind: 'typed', answers: ['4'] },
    { kind: 'dropdown', options: ['a', 'b'], correct: 1 },
  ]);
  const want = [
    { kind: 'typed', never: ['sulfite', 'sulfide'], tolerance_kind: 'exact', tolerance: null },
    { kind: 'number', never: [], tolerance_kind: 'percent', tolerance: '1.5' },
    { kind: 'number', never: [], tolerance_kind: 'exact', tolerance: null },
    { kind: 'dropdown', never: [], tolerance_kind: 'exact', tolerance: null },
  ];
  assert.deepEqual((await keysOf(q)).map((r) => ({ ...r })), want);
  const [{ d }] = await s.as(course.teacherId, 'select public.duplicate_question($1) as d', [q]);
  assert.deepEqual((await keysOf(d)).map((r) => ({ ...r })), want);

  await rejects(createBlanks([{ kind: 'typed', answers: ['Sulfate'], never: ['sulfate'] }]), /both accepts and never accepts/);
  await rejects(createBlanks([{ kind: 'typed', answers: ['a'], never: Array.from({ length: 21 }, (_, i) => `w${i}`) }]), /up to 20 words/);
  await rejects(createBlanks([{ kind: 'typed', answers: ['5'], tolerance_kind: 'percent' }]), /how close counts for blank 1/);
  await rejects(createBlanks([{ kind: 'typed', answers: ['5'], tolerance_kind: 'absolute', tolerance: '-1' }]), /how close counts for blank 1/);
  await rejects(createBlanks([{ kind: 'typed', answers: ['5'], tolerance_kind: 'percent', tolerance: '101' }]), /at most/);
  await rejects(createBlanks([{ kind: 'typed', answers: ['5'], tolerance_kind: 'near' }]), /choose how close/);
});

test('number answers: other units is saved and copied, and off unless asked for', async () => {
  const create = async (extra) =>
    (await s.as(course.teacherId, 'select public.create_number_question($1, $2, $3::jsonb, null) as q', [
      skill,
      'How much?',
      JSON.stringify({ answers: [{ kind: 'percent', written: '0.250', tolerance: '1' }], sig_figs: 3, unit: 'L', unit_aliases: [], ...extra }),
    ]))[0].q;
  const check = async (q, typed, unit) => (await s.owner('select is_correct, off_part from private.check_number_answer($1, $2, $3)', [q, typed, unit]))[0];
  const on = await create({ convert_units: true });
  const [{ d }] = await s.as(course.teacherId, 'select public.duplicate_question($1) as d', [on]);
  for (const q of [on, d]) assert.equal((await check(q, '250.', 'mL')).is_correct, true);
  const off = await create({});
  assert.deepEqual({ ...(await check(off, '250.', 'mL')) }, { is_correct: false, off_part: 'number' });
  assert.equal((await check(off, '0.250', 'liters')).is_correct, true);
  // No unit asked for: nothing to convert.
  const bare = await create({ unit: null, convert_units: true });
  const [r] = await s.as(course.teacherId, 'select convert_units from public.question_number_rules where question_id = $1', [bare]);
  assert.equal(r.convert_units, false);
  // A video question's key carries it too.
  const [{ v }] = await s.owner("select private.video_number_check_spec(private.number_spec($1)) ->> 'convert_units' as v", [on]);
  assert.equal(v, 'true');
});
