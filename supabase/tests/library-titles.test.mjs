// The mole ratios practice, check and test are renamed "Introduction to
// Stoichiometry" (20271214234000): three stored titles, and nothing else.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Session } from './lib/db.mjs';

const RENAME = fs.readFileSync(new URL('../migrations/20271214234000_mastery_lab_library_titles.sql', import.meta.url), 'utf8');
const WERE = {
  library_practice: ['practice-mole-ratios', { title: 'Practice: Mole ratios', skills: [{ title: 'Write a mole ratio', questions: [{ prompt: 'Practice: Mole ratios' }] }] }, 'Practice: Introduction to Stoichiometry'],
  library_checks: ['check-mole-ratios', { title: 'Check: Mole ratios', minutes: 15, questions: [{ prompt: 'Why?' }] }, 'Check: Introduction to Stoichiometry'],
  library_tests: ['test-mole-ratios', { title: 'Mole ratios test', minutes: 30, skills: [{ title: 'Write a mole ratio', draw: 2, questions: [] }] }, 'Introduction to Stoichiometry test'],
};
const TABLES = Object.keys(WERE);
let s;
before(async () => { s = await Session.open('library-titles'); });
after(() => s.close());

const all = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, Object.fromEntries((await s.owner(`select id, content from private.${t}`)).map((r) => [r.id, r.content]))])));
/** Whatever other tests keep in these tables comes back afterwards. */
async function trying(work) {
  await s.owner('begin');
  try {
    for (const t of TABLES) await s.owner(`delete from private.${t} where id = $1`, [WERE[t][0]]);
    await work();
  } finally {
    await s.owner('rollback');
  }
}
const put = (t, content) => s.owner(`insert into private.${t} (id, content) values ($1, $2)`, [WERE[t][0], content]);

test('the three titles change, their questions and everything else in the library stay, and again changes nothing', async () => {
  await trying(async () => {
    for (const t of TABLES) await put(t, WERE[t][1]);
    const was = await all();
    for (let i = 0; i < 2; i++) {
      await s.client.query(RENAME);
      const want = structuredClone(was);
      for (const t of TABLES) want[t][WERE[t][0]].title = WERE[t][2];
      assert.deepEqual(await all(), want);
    }
  });
});

test('one that isn\'t there, or has another title, is left alone', async () => {
  await trying(async () => {
    const [first, second] = TABLES;
    await put(first, { ...WERE[first][1], title: 'Mole ratios, my way' });
    await put(second, { ...WERE[second][1], title: 'check: mole ratios' });
    const was = await all();
    await s.client.query(RENAME);
    assert.deepEqual(await all(), was);
  });
});

test('nothing else follows from changing them: these tables have no triggers', async () => {
  const [{ n }] = await s.owner("select count(*)::int as n from pg_trigger where not tgisinternal and tgrelid = any (array['private.library_practice', 'private.library_checks', 'private.library_tests']::regclass[])");
  assert.equal(n, 0);
});
