// Runs fn(s) in one transaction with the named tables' own triggers off, for
// the browser tests' fixtures that move data back in time (LOCAL database
// only). Other sessions never see the triggers off: turning them off locks
// the table until the transaction ends, and they're back on before it does.
//
// With lanes running side by side (e2e/run.mjs), the app may be writing to
// these tables at the same moment. So every table is locked first, all at
// once, without waiting (NOWAIT): if any is busy, nothing is held, and it
// tries again shortly. Holding one lock while waiting for another is what
// made Postgres stop a run with "deadlock detected".
export async function withTriggersOff(s, tables, fn, { which = 'user' } = {}) {
  const names = tables.map((t) => `public.${t}`).join(', ');
  for (let attempt = 1; ; attempt += 1) {
    await s.begin();
    try {
      await s.query(`lock table ${names} in share row exclusive mode nowait`);
    } catch (error) {
      await s.rollback().catch(() => {});
      // 55P03: lock_not_available. Busy: wait a moment and try again.
      if (error.code === '55P03' && attempt < 200) {
        await new Promise((r) => setTimeout(r, 50 + Math.random() * 200));
        continue;
      }
      throw error;
    }
    try {
      for (const t of tables) await s.query(`alter table public.${t} disable trigger ${which}`);
      const result = await fn(s);
      for (const t of tables) await s.query(`alter table public.${t} enable trigger ${which}`);
      await s.commit();
      return result;
    } catch (error) {
      await s.rollback().catch(() => {});
      throw error;
    }
  }
}
