// Writes ab-days.ics and ab-days-changed.ics beside this file:
//   node lib/test/fixtures/school-calendar/write-fixtures.mjs 2026
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { schoolYearFeed } from './make-feed.mjs';

const start = Number(process.argv[2] ?? '2026');
const dir = path.dirname(fileURLToPath(import.meta.url));
const y1 = start + 1;
fs.writeFileSync(path.join(dir, 'ab-days.ics'), schoolYearFeed(start).text);
// A day removed (a Friday) and a title changed (a plain A day becomes a minimum day).
fs.writeFileSync(
  path.join(dir, 'ab-days-changed.ics'),
  schoolYearFeed(start, { remove: [`${y1}-01-08`], retitle: { [`${start}-12-15`]: 'Day A - Minimum Day' } }).text,
);
