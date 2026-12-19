// The browser tests' lanes (e2e/run.mjs). Each lane is a run of spec files
// IN NAME ORDER, one at a time, on its own freshly seeded accounts, exactly
// as the whole suite used to run; lanes run side by side.
//
// A lane is a list of file-name prefixes. Files that build on each other
// stay together (CHAINS below), so their order is kept:
//   - 16 releases results and 18 hands in the quiz that 21 uses;
//   - 23 writes the school calendar that 26 and 31 use (31 checks it's there).
// Every spec file falls in exactly one lane (run.mjs checks, and stops if a
// new file fits none: add its prefix to a lane). The lanes are balanced by how
// long each file took in a full run (Dec 18, 2026), and the 3D lab specs are
// spread out because they are the heaviest on the processor.
//
// Four lanes. The 3D lab specs share one lane ("labs"): each draws the lab
// in software (no graphics card in the test browser), which takes several
// processor cores, so two at once slowed everything (load over 100 on this
// 8-core Mac). The other lanes are pages and forms, which are light. Each
// run starts from an empty test database (e2e/stack.mjs). See
// docs/review/faster-checks.md.
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i).padStart(2, '0'));
export const LANES = [
  { name: 'a', prefixes: [...range(0, 14), '32'] },
  { name: 'b', prefixes: range(15, 22) },
  { name: 'c', prefixes: [...range(23, 29), '31', '44', '45', '46', '47', '48', '49'] },
  { name: 'labs', prefixes: ['30', '33', '34', '35', '36', '37', '38', '39', '40'] },
];

// These measure speed or timing (frames a second, a slowed processor, the
// first moments of a page), so they run last, alone, on a calm machine, as
// they were written to: the "quiet" lane, after every other lane is done.
export const QUIET = ['41', '42', '43'];

export const laneOf = (file) => {
  const prefix = file.replace(/^.*\//, '').slice(0, 2);
  if (!/^\d\d$/.test(prefix)) return null;
  if (QUIET.includes(prefix)) return 'quiet';
  return LANES.find((l) => l.prefixes.includes(prefix))?.name ?? null;
};

// The cloud checks (.github/workflows/checks.yml) give each lane its own
// computer. A lane too slow for one cloud computer (2 cores, no graphics
// card: the 3D labs draw in software) is split into this many parts there,
// each on its own computer. Locally, lanes are never split.
export const CLOUD_PARTS = { labs: 4 };

/** The cloud checks' shards: each lane, or each part of a split lane. */
export function cloudShards() {
  return [...LANES.map((l) => l.name), 'quiet'].flatMap((lane) => {
    const total = CLOUD_PARTS[lane] ?? 1;
    return Array.from({ length: total }, (_, i) =>
      total === 1 ? { lane, part: '', name: lane } : { lane, part: `${i + 1}/${total}`, name: `${lane}.${i + 1}` },
    );
  });
}

/**
 * Part `index` (1-based) of `total` of a lane's files: files that build on
 * each other (CHAINS) stay in one part, in order; the rest are dealt out in
 * name order.
 */
export function partOf(files, index, total) {
  const prefix = (f) => f.replace(/^.*\//, '').slice(0, 2);
  const groups = [];
  const byChain = new Map();
  for (const f of files) {
    const chain = CHAINS.find((c) => c.includes(prefix(f)));
    if (chain) {
      if (!byChain.has(chain)) groups.push(byChain.set(chain, []).get(chain));
      byChain.get(chain).push(f);
    } else groups.push([f]);
  }
  return groups.filter((_, i) => i % total === index - 1).flat().sort();
}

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
