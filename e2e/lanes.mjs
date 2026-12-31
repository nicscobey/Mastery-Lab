// The browser tests' lanes (e2e/run.mjs). Each lane is a run of spec files
// IN NAME ORDER, one at a time, on its own freshly seeded accounts, exactly
// as the whole suite used to run; lanes run side by side.
//
// A lane is a list of file-name prefixes. Files that build on each other
// stay together (CHAINS below), so their order is kept:
//   - 16 releases results and 18 hands in the quiz that 21 uses;
//   - 18 reads "Happening now" on the seeded teacher's Home, so no other file
//     that leaves a quiz open there (26, 27, 28, 29) belongs before it in its lane;
//   - 23 writes the school calendar that 26 and 31 use (31 checks it's there).
// Every spec file falls in exactly one lane (run.mjs checks, and stops if a
// new file fits none: add its prefix to a lane). The lanes are balanced by how
// long each file took in a full run (Dec 23, 2026), counting .both specs twice
// (Chromium and WebKit). A lane's tests are stopped at 45 minutes in the cloud, so keep
// them even: before adding a long spec, pick the shortest lane.
//
// Ten lanes. The 3D lab specs share one lane ("labs"): each draws the lab
// in software (no graphics card in the test browser), which takes several
// processor cores, so two at once slowed everything (load over 100 on this
// 8-core Mac). The other lanes are pages and forms, which are light. Each
// run starts from an empty test database (e2e/stack.mjs). See
// docs/review/faster-checks.md.
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i).padStart(2, '0'));
export const LANES = [
  { name: 'a', prefixes: [...range(0, 14), '32', '62', '67', '74', '78', '79', '84', '96', '98', '99'] },
  { name: 'b', prefixes: [...range(15, 22), '52', '53', '54', '56', '65', '66', '70', '72', '73', '75', '77', '80', '86', '94'] },
  { name: 'c', prefixes: [...range(23, 29), '31', '44', '45', '46', '47', '48', '49', '50', '51', '57', '58', '59', '60', '61', '63', '64', '68', '69', '71', '76'] },
  { name: 'd', prefixes: ['81', '90', '91', '92', '93', '95'] },
  { name: 'e', prefixes: ['87', '88', '89'] },
  // 17 of lane b's 42 minutes in the cloud (Dec 26, 2026).
  // 82-shared-start came from here: 11 of this lane's 42 minutes (Dec 30, 2026).
  { name: 'f', prefixes: ['85'] },
  // The library and notes made here, from lane a, which took 37 of its 45 minutes
  // before the notes came (Dec 28, 2026).
  { name: 'g', prefixes: ['97'] },
  // From lane d, which took 39 of its 45 minutes before the score so far came (Dec 29, 2026).
  // The quiz lock came from lane f (85), which took 38 with it and the quiz clock. The quiz clock
  // waits a lot, about 9 minutes in each browser: it came from lane g, which ran out of its
  // 45 minutes when the notes tests grew (Dec 30, 2026).
  { name: 'h', prefixes: ['83'] },
  // Half of lane c, which took 44 of its 45 minutes once 82-shared-start was in it (Dec 30, 2026).
  { name: 'i', prefixes: ['82'] },
  { name: 'labs', prefixes: ['30', '33', '34', '35', '36', '37', '38', '39', '40'] },
];

// These measure speed or timing (frames a second, a slowed processor, the
// first moments of a page), so they run last, alone, on a calm machine, as
// they were written to: the "quiet" lane, after every other lane is done.
export const QUIET = ['41', '42', '43', '55'];

export const laneOf = (file) => {
  const prefix = file.replace(/^.*\//, '').slice(0, 2);
  if (!/^\d\d$/.test(prefix)) return null;
  if (QUIET.includes(prefix)) return 'quiet';
  return LANES.find((l) => l.prefixes.includes(prefix))?.name ?? null;
};

// The 3D lab specs (the whole labs lane, and the lab speed check 41) run on
// the Mac only. A cloud computer has 2 cores and no graphics card, so a 3D
// lab drawn in software takes over 90 seconds to load there and they time
// out (Dec 19, 2026). Every other spec runs in the cloud checks
// (.github/workflows/checks.yml). Locally:
//   npm run test:e2e -- --mac-only     just these
//   npm run test:e2e                   everything, as before
export const MAC_ONLY = [...LANES.find((l) => l.name === 'labs').prefixes, '41'];
export const isMacOnly = (file) => MAC_ONLY.includes(file.replace(/^.*\//, '').slice(0, 2));

// The photo hand-in specs' WebKit runs also stay on the Mac (their Chromium
// runs are in the cloud). The cloud's WebKit (Linux) reads photos and names
// downloads differently from Safari ("Cell diagram.zip" became
// "Cell_diagram.zip"), so they failed there every time but pass on the Mac
// (Dec 22, 2026). `--mac-only` runs them in WebKit; `--cloud` in Chromium.
// Both must pass before a deploy (docs/how-we-work.md).
export const WEBKIT_ON_MAC = ['52', '53', '56'];
export const isWebkitOnMac = (file) => WEBKIT_ON_MAC.includes(file.replace(/^.*\//, '').slice(0, 2));
/** Matches the WEBKIT_ON_MAC spec files (for playwright.config.ts). */
export const webkitOnMacPattern = new RegExp(`(^|/)(${WEBKIT_ON_MAC.join('|')})-[^/]*\\.spec\\.ts$`);

/** The cloud checks' shards: each lane on its own computer, except a lane that is all Mac-only. */
export const cloudLanes = () =>
  [...LANES.map((l) => l.name), 'quiet'].filter((name) => name === 'quiet' || !LANES.find((l) => l.name === name).prefixes.every((p) => MAC_ONLY.includes(p)));

// Files that build on earlier ones. Running a later file on its own (a
// partial run) brings the earlier ones of its chain along, in order.
export const CHAINS = [
  ['15', '16', '17', '18', '21'], // build an assessment, sit it, results, live view, controls
  ['23', '26', '31'], // the school calendar, then the pages that use it
];

/** The files to run so each picked file has the earlier files it needs. */
export function withPrerequisites(picked, allSpecs) {
  const prefix = (f) => f.replace(/^.*\//, '').slice(0, 2);
  const need = new Set(picked);
  for (const f of picked) {
    for (const chain of CHAINS) {
      const at = chain.indexOf(prefix(f));
      if (at <= 0) continue;
      const before = new Set(chain.slice(0, at));
      for (const g of allSpecs) if (before.has(prefix(g)) && !g.includes('.webkit.')) need.add(g);
    }
  }
  return allSpecs.filter((f) => need.has(f));
}
