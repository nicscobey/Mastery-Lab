// The density lab is Coming soon, so the database refuses to start it
// (private.lab_is_available). The browser tests of a student's saved density
// attempt open it in the LOCAL database while they run, then close it again.
//   node e2e/lab-gate.mjs open|close
import { localSupabase } from './local-supabase.mjs';

// As the newest migration has it (lib/labs/titration/test/registry.test.ts compares that with the catalog).
const LIVE = "'titration', 'unlabeled-jar', 'lesson-mole-ratios', 'lesson-balancing-equations', 'dissection-abs', 'dissection-arm', 'dissection-forearm', 'dissection-thigh', 'dissection-leg', 'dissection-arm-bones', 'dissection-leg-bones', 'dissection-trunk-bones', 'dissection-skull-bones'";
const labs = { open: `${LIVE}, 'density'`, close: LIVE }[process.argv[2]];
if (!labs) throw new Error('Usage: node e2e/lab-gate.mjs open|close');
process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const s = await Session.open('e2e-lab-gate');
try {
  await s.owner(`create or replace function private.lab_is_available(p_lab_id text) returns boolean language sql immutable set search_path = '' as $$ select p_lab_id in (${labs}) $$`);
} finally {
  await s.close();
}
