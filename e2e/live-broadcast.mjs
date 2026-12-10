// Sends live messages on a period test's private channel from the LOCAL
// database, as the database's own triggers do (browser tests only).
//   node e2e/live-broadcast.mjs <periodTestId> '<json array of messages>'
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [periodTestId, json] = process.argv.slice(2);
const s = await Session.open('e2e-live-broadcast');
try {
  for (const m of JSON.parse(json)) {
    await s.owner("select realtime.send($1::jsonb, 'live', $2, true)", [JSON.stringify(m), `assessment:${periodTestId}`]);
  }
} finally {
  await s.close();
}
