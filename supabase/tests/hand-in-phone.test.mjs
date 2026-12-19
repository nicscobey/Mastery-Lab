// Photo hand-in, step 2 (docs/hand-in-grader-calendar-design.md, Part 1;
// queue H2): a phone with no sign-in adds pages to one student's draft with
// a QR link or a short code. Expired, stopped, used and guessed codes are
// refused; a code adds only to its own student's draft; the phone sees only
// the first name and the title; wrong guesses are limited. Run as the real
// roles, the phone as a signed-out visitor (anon).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('hand-in-phone');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const hour = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();

// A signed-out visitor: the phone.
async function anon(sql, params = []) {
  await s.begin(null);
  try {
    await s.query('set local role anon');
    const rows = await s.query(sql, params);
    await s.commit();
    return rows;
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

// Bytes that start like a JPEG.
const jpeg = (n = 400) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(n)]);
const META = JSON.stringify({ width: 1500, height: 2000, sharpness: 200, brightness: 170 });
const send = (token, photo = jpeg(), thumb = jpeg(200)) =>
  anon('select public.add_hand_in_phone_page($1, $2::jsonb, $3, $4) as n', [token, META, photo, thumb]);

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1] = c.periods;
  const { id: unit } = await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1']);
  const { id: item } = await one(t, 'select public.new_hand_in($1, $2, null, $3) as id', [c.courseId, unit, 'Lab write-up']);
  const { id: aid } = await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [item, p1.id, at(-hour), at(24 * hour)]);
  const a = await enrollStudent(s, p1.code, 'ana');
  const b = await enrollStudent(s, p1.code, 'ben');
  await s.owner("update public.profiles set display_name = 'Ana Lopez' where id = $1", [a]);
  return { t, c, p1, unit, item, aid, a, b };
}
const start = async (uid, aid) => (await one(uid, 'select public.start_hand_in_phone($1) as r', [aid])).r;

test('a code lets the phone add pages to that student\'s draft only, and shows just the first name and title', async () => {
  const x = await setup();
  const code = await start(x.a, x.aid);
  assert.match(code.token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(code.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{3} [ABCDEFGHJKMNPQRSTUVWXYZ2-9]{3}$/);
  // Only hashes are kept.
  const [{ n: plain }] = await s.owner(
    "select count(*)::int as n from public.hand_in_phone_codes where encode(token_hash, 'escape') like '%' || $1 || '%'", [code.token]);
  assert.equal(plain, 0);

  const [{ i: info }] = await anon('select public.hand_in_phone_info($1) as i', [code.token]);
  assert.deepEqual(Object.keys(info).sort(), ['expires_at', 'first_name', 'max_pages', 'pages', 'photo_check', 'title']);
  assert.equal(info.first_name, 'Ana');
  assert.equal(info.title, 'Lab write-up');
  assert.equal(info.pages, 0);
  assert.equal(info.photo_check, 'normal');

  assert.equal((await send(code.token))[0].n, 1);
  assert.equal((await send(code.token))[0].n, 2);
  // The phone can't read anything else.
  for (const table of ['hand_in_phone_pages', 'hand_in_phone_codes', 'hand_in_pages', 'hand_in_versions', 'profiles']) {
    await rejects(anon(`select * from public.${table} limit 1`), '42501');
  }
  await rejects(anon('select public.claim_hand_in_phone_pages($1)', [x.aid]), '42501');
  await rejects(anon('select public.start_hand_in_phone($1)', [x.aid]), '42501');

  // Only Ana's computer picks them up, at most 4 at a time; Ben gets none.
  assert.equal((await s.as(x.b, 'select * from public.claim_hand_in_phone_pages($1)', [x.aid])).length, 0);
  assert.equal((await s.as(x.t, 'select * from public.claim_hand_in_phone_pages($1)', [x.aid])).length, 0);
  const claimed = await s.as(x.a, 'select * from public.claim_hand_in_phone_pages($1)', [x.aid]);
  assert.equal(claimed.length, 2);
  assert.equal(claimed[0].photo[0], 0xff);
  // Taken pages aren't handed out again (until 2 minutes pass).
  assert.equal((await s.as(x.a, 'select * from public.claim_hand_in_phone_pages($1)', [x.aid])).length, 0);
  await s.owner("update public.hand_in_phone_pages set claimed_at = now() - interval '3 minutes' where id = $1", [claimed[0].id]);
  assert.equal((await s.as(x.a, 'select * from public.claim_hand_in_phone_pages($1)', [x.aid])).length, 1);
  // Ben can't drop Ana's; Ana can.
  await s.as(x.b, 'select public.drop_hand_in_phone_page($1)', [claimed[0].id]);
  assert.equal((await s.owner('select count(*)::int as n from public.hand_in_phone_pages where id = $1', [claimed[0].id]))[0].n, 1);
  await s.as(x.a, 'select public.drop_hand_in_phone_page($1)', [claimed[0].id]);
  assert.equal((await s.owner('select count(*)::int as n from public.hand_in_phone_pages where id = $1', [claimed[0].id]))[0].n, 0);

  // Not a JPEG, or too big: refused.
  await rejects(send(code.token, Buffer.from('%PDF-1.7 not a photo, long enough to pass the size check '.repeat(3))), '22023');
  await rejects(send(code.token, jpeg(), Buffer.from('nope'.repeat(40))), '22023');
  // The state the computer polls.
  const state = (await one(x.a, 'select public.hand_in_phone_state($1) as r', [x.aid])).r;
  assert.equal(state.live, true);
  assert.equal(state.waiting, 1);
  assert.equal((await one(x.b, 'select public.hand_in_phone_state($1) as r', [x.aid])).r.live, false);
});

test('expired, stopped, replaced and used codes are refused; so is a closed or archived hand-in', async () => {
  const x = await setup();
  const first = await start(x.a, x.aid);
  // A new code stops the old one.
  const second = await start(x.a, x.aid);
  assert.equal((await anon('select public.hand_in_phone_info($1) as i', [first.token]))[0].i, null);
  await rejects(send(first.token), '55000');
  assert.equal((await send(second.token))[0].n, 1);
  // Stopped.
  await s.as(x.a, 'select public.stop_hand_in_phone($1)', [x.aid]);
  await rejects(send(second.token), '55000');
  // Expired (15 minutes).
  const third = await start(x.a, x.aid);
  await s.owner("update public.hand_in_phone_codes set expires_at = now() - interval '1 second' where student_id = $1 and stopped_at is null", [x.a]);
  assert.equal((await anon('select public.hand_in_phone_info($1) as i', [third.token]))[0].i, null);
  await rejects(send(third.token), '55000');
  // Used: once they hand in, the code stops.
  const fourth = await start(x.a, x.aid);
  const path = `${x.a}/${x.aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(x.a, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  await s.as(x.a, 'select public.add_hand_in_page($1, $2::jsonb)', [x.aid, JSON.stringify({ path, kind: 'image', source: 'phone', bytes: 1000 })]);
  await s.as(x.a, 'select public.hand_in_work($1)', [x.aid]);
  await rejects(send(fourth.token), '55000');
  assert.equal((await one(x.a, 'select public.hand_in_phone_state($1) as r', [x.aid])).r.live, false);
  // Archived: refused.
  const fifth = await start(x.a, x.aid);
  await s.as(x.t, 'select public.set_hand_in_assignment_archived($1, true)', [x.aid]);
  await rejects(send(fifth.token), '55000');
  await rejects(start(x.a, x.aid), '42501');
  // Removed from the period: refused.
  await s.as(x.t, 'select public.set_hand_in_assignment_archived($1, false)', [x.aid]);
  const sixth = await start(x.b, x.aid);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.b]);
  await rejects(send(sixth.token), '55000');
  // Made-up tokens: nothing.
  for (const bad of ['', 'x', 'A'.repeat(43), "' or 1=1 --"]) {
    assert.equal((await anon('select public.hand_in_phone_info($1) as i', [bad]))[0].i, null);
  }
});

test('the short code works typed any way; wrong guesses are limited for everyone', async () => {
  const x = await setup();
  const code = await start(x.a, x.aid);
  for (const typed of [code.code, code.code.toLowerCase(), code.code.replace(' ', '-'), ` ${code.code.replace(' ', '')} `]) {
    const [{ t }] = await anon('select public.redeem_hand_in_phone_code($1) as t', [typed]);
    assert.match(t, /^[A-Za-z0-9_-]{43}$/);
    const [{ i }] = await anon('select public.hand_in_phone_info($1) as i', [t]);
    assert.equal(i.first_name, 'Ana');
  }
  // A redeemed token stops with the code.
  const [{ t: viaCode }] = await anon('select public.redeem_hand_in_phone_code($1) as t', [code.code]);
  await s.as(x.a, 'select public.stop_hand_in_phone($1)', [x.aid]);
  assert.equal((await anon('select public.hand_in_phone_info($1) as i', [viaCode]))[0].i, null);
  assert.equal((await anon('select public.redeem_hand_in_phone_code($1) as t', [code.code]))[0].t, null);

  // Wrong guesses: null, and after 100 in 10 minutes, every try is refused.
  await s.owner('delete from public.hand_in_code_guesses');
  const live = await start(x.b, x.aid);
  for (let i = 0; i < 99; i += 1) {
    assert.equal((await anon('select public.redeem_hand_in_phone_code($1) as t', ['ZZZ 222']))[0].t, null);
  }
  assert.equal((await anon('select public.redeem_hand_in_phone_code($1) as t', ['nonsense']))[0].t, null);
  await rejects(anon('select public.redeem_hand_in_phone_code($1)', ['ZZZ 223']), '55000');
  await rejects(anon('select public.redeem_hand_in_phone_code($1)', [live.code]), '55000');
  // The QR link still works; the limit lifts as old guesses age.
  assert.equal((await anon('select public.hand_in_phone_info($1) as i', [live.token]))[0].i.first_name.length > 0, true);
  await s.owner("update public.hand_in_code_guesses set at = now() - interval '11 minutes'");
  assert.match((await anon('select public.redeem_hand_in_phone_code($1) as t', [live.code]))[0].t, /^[A-Za-z0-9_-]{43}$/);
});

test('the phone can add at most 20 pages, counting the draft', async () => {
  const x = await setup();
  const code = await start(x.a, x.aid);
  for (let i = 0; i < 3; i += 1) {
    const path = `${x.a}/${x.aid}/draft/${crypto.randomUUID()}.jpg`;
    await s.as(x.a, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
    await s.as(x.a, 'select public.add_hand_in_page($1, $2::jsonb)', [x.aid, JSON.stringify({ path, kind: 'image', source: 'file', bytes: 1000 })]);
  }
  for (let n = 4; n <= 20; n += 1) assert.equal((await send(code.token, jpeg(100), jpeg(100)))[0].n, n);
  await rejects(send(code.token, jpeg(100), jpeg(100)), '22023');
  assert.equal((await anon('select public.hand_in_phone_info($1) as i', [code.token]))[0].i.pages, 20);
});
