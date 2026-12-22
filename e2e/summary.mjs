// Counts a merged Playwright JSON report: used by e2e/run.mjs, and by the
// cloud checks (e2e/ci-summary.mjs) after they merge every lane's report.
import { existsSync, readFileSync } from 'node:fs';

export function summarize(file) {
  const out = { passed: 0, failed: 0, flaky: 0, skipped: 0, didNotRun: 0, failures: [] };
  if (!existsSync(file)) return { ...out, failed: 1, failures: ['no results were written'] };
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const walk = (suite, file) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        const results = t.results ?? [];
        if (t.status === 'expected') out.passed += 1;
        else if (t.status === 'flaky') {
          out.flaky += 1;
          out.failures.push(`(flaky) [${t.projectName}] ${file} › ${spec.title}`);
        } else if (t.status === 'skipped') {
          if (results.length === 0 || results.every((r) => r.status === 'skipped' && !(r.annotations ?? []).some((a) => a.type === 'skip')) && !(t.annotations ?? []).some((a) => a.type === 'skip')) out.didNotRun += 1;
          else out.skipped += 1;
        } else {
          out.failed += 1;
          out.failures.push(`[${t.projectName}] ${file} › ${spec.title}`);
        }
      }
    }
    for (const s of suite.suites ?? []) walk(s, file);
  };
  for (const s of report.suites ?? []) walk(s, s.file);
  return out;
}
