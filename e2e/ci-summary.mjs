// The cloud checks' last step (.github/workflows/checks.yml): after every
// lane's report is merged into one (e2e/.run/results.json), prints the same
// "Full suite: …" line as `npm run test:e2e`, and fails unless every cloud
// lane (e2e/lanes.mjs) sent its report. The Mac-only specs (MAC_ONLY) are not
// part of it: they run on the Mac (npm run test:e2e -- --mac-only).
//   node e2e/ci-summary.mjs <folder of blob reports> <results.json>
import { readdirSync } from 'node:fs';
import { cloudLanes } from './lanes.mjs';
import { summarize } from './summary.mjs';

const [blobs, results] = process.argv.slice(2);
const lanes = cloudLanes();
const sent = new Set(readdirSync(blobs).map((f) => /^lane-([^-]+)-/.exec(f)?.[1]).filter(Boolean));
const missing = lanes.filter((l) => !sent.has(l));
const s = summarize(results);
console.log(
  `Full suite (cloud, without the Mac-only 3D lab specs): ${s.passed} passed, ${s.failed} failed, ${s.flaky} flaky, ${s.skipped} skipped, ${s.didNotRun} didn't run.`,
);
for (const f of s.failures) console.log(`  FAILED  ${f}`);
if (missing.length) console.log(`No report from lane(s) ${missing.join(', ')}: those tests didn't run.`);
process.exit(s.failed === 0 && missing.length === 0 ? 0 : 1);
