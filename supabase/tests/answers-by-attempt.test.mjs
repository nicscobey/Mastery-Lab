// One session's answers are found by index, never by reading every answer
// (20261230120000_mastery_lab_answers_by_attempt.sql).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';

let s;
before(async () => {
  s = await Session.open('answers-by-attempt');
});
after(() => s.close());

test('question_responses has an index that starts with attempt_id', async () => {
  const rows = await s.owner(`
    select i.indexrelid::regclass::text as name
    from pg_index i
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where i.indrelid = 'public.question_responses'::regclass and a.attname = 'attempt_id' and i.indisvalid and i.indpred is null`);
  assert.equal(rows.length, 1);
  assert.match(rows[0].name, /question_responses_attempt_idx$/);
});
