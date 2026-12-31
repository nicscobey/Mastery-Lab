// Which browser specs to run for a branch's changes (npm run test:e2e -- --changed).
// This is for the quick runs while building. The full suite still runs, and
// must pass, before every deploy (docs/how-we-work.md).
//
// How a changed file picks specs:
//   1. a changed spec file runs itself;
//   2. a changed page, component or lib file: every page that imports it
//      (directly or through other files) is found, and the specs that visit
//      those pages run (SPEC_PAGES below);
//   3. anything that every page shares (the root layouts, the sidebar,
//      sign-in, styles), database migrations, the test setup itself, the
//      build settings or packages: the full suite. So does any file this
//      can't place, so a gap here makes the run bigger, never smaller.
//   4. docs and the database tests alone: no browser specs.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// The pages each spec visits or clicks through to: "*" is any id, "/**" is
// that page and every page inside it; "" is Home. Keep this up to date when a
// spec starts visiting a new page.
export const SPEC_PAGES = {
  '00-screenshots': ['', 'classes', 'classes/*/**', 'labs'],
  '01-navigation': ['', 'classes', 'classes/*', 'question-bank/*/**', 'reviews/*/**'],
  '02-units': ['classes/*', 'classes/*/units/**'],
  '03-skill': ['classes/*/skills/**', 'classes/*/units/**'],
  '04-create': ['classes/*/skills/new/**', 'question-bank/**', 'reviews/new/**', 'classes/*/units/**'],
  '05-student': ['', 'classes/*', 'classes/*/work/**', 'classes/*/skills/*/**', 'classes/*/units/**'],
  '06-practice-page': ['classes/*/practice/*/**', 'classes/*/skills/*/**', 'assignments/*/**'],
  '07-phase3': ['', 'classes/*', 'question-bank/**', 'reviews/**', 'classes/*/practice/**'],
  '08-students': ['', 'classes', 'classes/*/students/**', 'classes/*/periods/**'],
  '09-grades': ['', 'classes/*', 'classes/*/settings/**', 'classes/*/grades/**', 'classes/*/students/**'],
  '09-grades-menu.both': ['classes/*/grades/**'],
  '09-grades-scores.both': ['classes/*/grades/**'],
  '09-grades-typing.both': ['classes/*/grades/**'],
  '09-grades-widths.both': ['classes/*/grades/**'],
  '10-student-pages': ['', 'classes/*', 'classes/*/work/**', 'classes/*/skills/**', 'assignments/*/**'],
  '11-practice': ['assignments/*/**', 'attempts/*/**'],
  '12-first-version-labs': ['classes/*/units/**', 'labs/**'],
  '12-labs-in-units': ['', 'classes/*', 'classes/*/work/**', 'classes/*/units/**', 'classes/*/practice/*/**', 'classes/*/labs/*/**', 'classes/*/grades/**', 'classes/*/periods/**', 'labs/**'],
  '13-late-labs': ['', 'classes/*/grades/**', 'classes/*/labs/*/**', 'classes/*/students/*/**', 'labs/**'],
  '14-sidebar': ['', 'classes/*'],
  '15-test-builder': ['classes/*/units/**', 'classes/*/tests/**', 'profile/school-calendar/**'],
  '16-test-sitting': ['tests/*/**', 'classes/*/units/**', 'classes/*/tests/**'],
  '17-test-results': ['classes/*/grades/**', 'classes/*/units/**', 'classes/*/tests/**'],
  '18-tests-live': ['', 'profile', 'tests/*/**', 'classes/*/units/**', 'classes/*/tests/**'],
  '19-test-alerts.webkit': ['profile', 'classes/*/tests/**'],
  '20-reference-sheets.both': ['classes/*/tests/**', 'tests/*/**'],
  '21-tests-controls': ['tests/*/**', 'classes/*/units/**', 'classes/*/tests/**'],
  '22-full-credit': ['', 'my-work', 'classes/*', 'classes/*/work/**', 'family/**'],
  '22-student-home': ['', 'classes', 'cal/**', 'assignments/*/**'],
  '23-school-calendar-switch': ['profile/school-calendar/**'],
  '23-school-calendar-weekdays': ['profile/school-calendar/**'],
  '23-school-calendar': ['', 'profile', 'profile/school-calendar/**'],
  '24-class-settings': ['classes/*'],
  '25-rich-text-keys.both': ['dev/rich-text/**'],
  '25-rich-text': ['dev/rich-text/**'],
  '26-assessment-page': ['classes/*/tests/**', 'tests/*/**', 'profile/school-calendar/**', 'classes/*/settings/**'],
  '27-after-assigning': ['classes/*/tests/**'],
  '28-late-policy': ['classes/*/tests/**', 'classes/*/settings/**'],
  '29-attempts': ['', 'my-work', 'classes/*/tests/**', 'tests/*/**'],
  '30-lab-grips': ['labs/*/lab/**'],
  '31-practice-page': ['', 'classes/*', 'classes/*/units/**', 'classes/*/practice/**', 'assignments/*/**'],
  '32-printing': ['classes/*/tests/**', 'print/**'],
  '33-lab-actions': ['labs/*/lab/**'],
  '34-lab-notebook': ['labs/*/lab/**'],
  '35-lab-preview-note': ['labs/*/lab/**'],
  '36-density-lab': ['classes/*/units/**', 'labs/**', 'classes/*/labs/*/**'],
  '37-lab-fast-start': ['labs/*/lab/**'],
  '38-lab-controls': ['labs/*/lab/**'],
  '38-lab-saves': ['login', 'labs/**'],
  '38-lab-touch': ['labs/*/lab/**'],
  '39-first-version-labs': ['labs/**'],
  '39-dissection-lab': ['labs/**', 'classes/*/units/**'],
  '39-investigation-bench': ['labs/*/lab/**'],
  '39-every-lab': ['labs/*/lab/**'],
  '40-lab-screens': ['labs/*/lab/**'],
  '41-lab-speed': ['labs/*/lab/**'],
  '42-page-jumps.both': ['', 'profile', 'classes/*', 'classes/*/overview/**', 'classes/*/work/**', 'classes/*/labs/*/**', 'classes/*/practice/**', 'classes/*/settings/**'],
  '43-early-clicks.both': ['', 'classes/*/tests/**', 'classes/*/practice/**'],
  '44-long-lists': ['classes/*/grades/**', 'classes/*/units/**', 'classes/*', 'login'],
  '45-course-import.both': ['classes/*/import/**', 'classes/*/units/**', 'api/course-imports/**'],
  '98-tests-on-their-days.both': ['', 'still-open', 'classes/*/tests/**'],
  '98-home-news.both': ['', 'class-news/**', 'needs-grading', 'needs-attention', 'coming-up', 'my-work', 'profile/news', 'classes/*', 'api/news'],
  '99-canvas-grade-setup.both': ['classes/*/import/**', 'classes/*/units/**', 'classes/*/hand-ins/**', 'classes/*/settings/**', 'api/course-imports/**'],
  '86-admin-classes.both': ['', 'login', 'classes', 'classes/*/**', 'admin/classes', 'admin/people/**', 'profile/news'],
  '86-admin-people.both': ['login', 'auth/**', 'admin', 'admin/people/**', 'profile'],
  '89-investigation-lab': ['my-work', 'needs-grading', 'labs/**', 'classes/*/labs/*/**', 'classes/*/grades/**'],
  '89-letter-grades.both': ['login', 'admin', 'classes/*/grades/**', 'classes/*/settings/**', 'classes/*/students/*/**'],
  '95-confirm-dates.both': ['login', 'classes/*/tests/**', 'classes/*/grades/**', 'classes/*/settings/**'],
  '81-save-changes.both': ['login', 'classes/*', 'classes/*/tests/**', 'classes/*/resources/*/**', 'hand-ins/*/**', 'resources/*/**'],
  '56-hand-in-file-types.both': ['login', 'classes/*/hand-ins/**', 'classes/*/settings/**', 'hand-ins/*/**'],
  '90-drop-lowest.both': ['login', 'classes/*/grades/**', 'classes/*/settings/**', 'classes/*/students/*/**'],
  '91-semesters.both': ['login', 'admin', 'classes', 'classes/*/grades/**', 'classes/*/students/*/**', 'classes/*/practice/**'],
  '92-close-semester.both': ['login', 'admin', 'classes/*', 'classes/*/grades/**'],
  '93-quarters.both': ['login', 'admin', 'classes/*/grades/**', 'classes/*/settings/**', 'classes/*/practice/**'],
  '85-shared-browser.both': ['login', 'videos/**', 'hand-ins/*/**', 'api/video-progress', 'api/hand-in-phone'],
  '82-shared-start.both': ['login', 'tests/*/**', 'labs/**', 'assignments/*', 'attempts/*'],
  '85-test-alerts.both': ['profile'],
  '85-lab-saves': ['login', 'labs/**', 'tests/*/**'],
  '83-leaving-a-test': ['login', '', 'tests/*/**', 'classes/*/tests/**', 'api/waiting/**', 'api/test-events/**'],
  '83-quiz-clock.both': ['login', 'tests/*/**'],
  '83-leaving-and-score.both': ['login', 'tests/*/**', 'classes/*/tests/**'],
  '85-signed-out-quiz': ['login', 'tests/*/**'],
  '85-lost-connection': ['login', 'tests/*/**', 'assignments/*/**', 'classes/*/units/**'],
  '85-early-typing.both': ['login', 'classes/*/materials/**', 'classes/*/grades/**', 'classes/*/students/**'],
  '85-lost-reply.both': ['login', 'classes/*/resources/*/**', 'classes/*/settings/**', 'classes/*/hand-ins/**', 'classes/*/skills/**', 'classes/*/units/**', 'class-news/**', 'classes/*/tests/**'],
  '85-open-lists.both': ['login', 'classes/*/tests/**', 'classes/*/practice/**', 'classes/*/resources/*/**'],
  '85-pick-questions': ['login', 'classes/*/tests/**', 'api/skill-questions/**'],
  '85-kept-pages.both': ['login', 'classes/*/resources/*/**', 'classes/*/syllabus/**', 'classes/*/tests/**', 'classes/*/practice/**', 'classes/*/skills/**', 'classes/*/units/**', 'resources/*/**'],
  '85-second-look.both': ['login', 'classes/*/skills/**', 'classes/*/materials/**'],
  '85-two-graders.both': ['login', 'classes/*/hand-ins/**', 'classes/*/grades/**'],
  '85-two-windows.both': ['login', 'classes/*/settings/**', 'classes/*/syllabus/**', 'classes/*/tests/**', 'classes/*/rubrics/**'],
  '86-admin.both': ['login', 'admin'],
  '87-attendance-conduct.both': ['', 'family/*/**', 'attendance', 'conduct', 'observers'],
  '86-observers.both': ['', 'login', 'join/**', 'joined', 'sign-in-link/**', 'new-password', 'observers/**', 'family/**', 'admin', 'profile', 'classes/*/students/*/**'],
  '87-grades-page.both': ['login', '', 'classes/*/grades/**', 'classes/*/settings/**', 'family/**'],
  '87-grades-over-time.both': ['login', '', 'grades-over-time', 'classes/*/grades/**', 'family/**'],
  '87-some-students.both': ['login', '', 'classes/*', 'classes/*/overview/**', 'classes/*/work/**', 'classes/*/students', 'classes/*/teams/**', 'classes/*/grades/**', 'classes/*/tests/**', 'classes/*/practice/**', 'classes/*/labs/*', 'classes/*/videos/**', 'classes/*/hand-ins/**', 'hand-ins/*/**', 'print/groups/**'],
  '87-class-grade.both': ['login', 'classes/*', 'classes/*/grades/**', 'classes/*/students/*/**'],
  '83-rubrics.both': ['login', 'classes/*/rubrics/**', 'classes/*/hand-ins/**', 'hand-ins/*/**', 'print/**', 'classes/*/grades/**', 'family/**'],
  '82-points-stay': ['login', 'classes/*/tests/**', 'tests/*/**'],
  '83-rubric-answers': ['login', 'classes/*/tests/**', 'classes/*/rubrics/**', 'tests/*/**'],
  '83-score-so-far.both': ['', 'login', 'tests/*/**', 'classes/*/tests/**', 'classes/*/grades/**', 'family/**', 'api/news'],
  '83-after-score.both': ['login', 'tests/*/**', 'classes/*/tests/**', 'classes/*/settings/**', 'classes/*/grades/**', 'family/**'],
  '84-help.both': ['', 'login', 'tests/*/**', 'needs-attention', 'admin/**', 'family/**', 'api/help', 'api/news'],
  '88-class-overview.both': ['login', 'classes/*', 'classes/*/overview/**', 'classes/*/work/**', 'family/**', 'resources/*/**', 'tests/*', 'labs/*'],
  '89-co-teachers.both': ['', 'login', 'classes', 'classes/*/**', 'class-news/**', 'resources/*/**'],
  '88-look': ['library/**', '', 'login', 'signup', 'classes', 'classes/*/**', 'assignments/*', 'labs/**', 'profile/**'],
  '89-how-submitted.both': ['', 'login', 'coming-up', 'classes/*', 'classes/*/overview/**', 'classes/*/work/**', 'classes/*/units/**', 'classes/*/materials/**', 'classes/*/hand-ins/**', 'hand-ins/*/**', 'family/**', 'cal/**'],
  '89-tabs-line.both': ['login', 'classes/*', 'classes/*/tests/**', 'classes/*/practice/**', 'classes/*/videos/**', 'classes/*/hand-ins/**', 'family/**'],
  '89-scroll-shadow.both': ['login', 'classes/*/resources/**', 'classes/*/grades/**', 'classes/*/notes/**', 'print/**', 'tests/*/**', 'family/**'],
  '88-shows-sooner': ['classes/*/units/**'],
  '90-materials.both': ['', 'login', 'classes/*/materials/**', 'classes/*/units/**', 'classes/*/hand-ins/*/**', 'classes/*/resources/*/**', 'classes/*/settings/**', 'classes/*/practice/**', 'api/find/**', 'api/student-view/**'],
  '94-units-drag.both': ['classes/*/units/**'],
  '95-notes.both': ['', 'login', 'classes/*/units/**', 'classes/*/materials/**', 'classes/*/notes/**', 'notes/**', 'family/**'],
  '96-wayfinding.both': ['', 'login', 'needs-attention', 'classes/*/**', 'hand-ins/*/**', 'tests/*', 'family/**', 'profile'],
  '97-made-notes.both': ['login', 'classes/*/units/**', 'classes/*/notes/**', 'notes/**', 'present/**', 'print/notes/**', 'family/**'],
  '97-library.both': ['', 'login', 'library/**', 'classes/*/units/**', 'classes/*/materials/**', 'classes/*/notes/**', 'labs/*'],
  '97-library-tests.both': ['login', 'library/**', 'classes/*/units/**', 'classes/*/tests/**', 'classes/*/skills/*/questions/**', 'classes/*/practice/*/preview', 'tests/*'],
  '99-lessons': ['', 'classes/*/units/**', 'classes/*/materials/**', 'classes/*/labs/*/**', 'classes/*/grades/**', 'labs/**'],
  '99-lessons.webkit': ['labs/*/lab/**'],
  '46-change-period.both': ['assignments/*/**', 'classes/*/grades/**', 'classes/*/students/**', 'login'],
};

// Shared by every page, or not app code at all: the full suite.
const FULL = [
  /^app\/layout\.tsx$/,
  /^app\/\([a-z]+\)\/layout\.tsx$/,
  /^app\/(error|global-error|not-found)\.tsx$/,
  /^app\/\([a-z]+\)\/(error|not-found)\.tsx$/,
  /^app\/(globals|look)\.css$/,
  /^proxy\.ts$/,
  /^next\.config\.ts$/,
  /^package(-lock)?\.json$/,
  /^tsconfig\.json$/,
  /^playwright\.config\.ts$/,
  /^supabase\/migrations\//,
  /^supabase\/config/,
  /^e2e\/(?!\d\d-).*/, // seed, fixtures, helpers, this runner
  /^public\//,
];
// Not part of the app the browser tests run: nothing to run for these alone.
const NONE = [/^docs\//, /^supabase\/tests\//, /\.md$/, /^lib\/.*\/test\//, /^lib\/test\//, /^samples\//, /^canvas-exports\//, /^scripts\//, /^\.gitignore$/, /^AGENTS\.md$/, /^CLAUDE\.md$/];

const SRC = /\.(tsx?|mjs|js|css)$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (SRC.test(name)) out.push(p);
  }
  return out;
}

function resolveImport(root, from, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(root, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const ext of ['', '.ts', '.tsx', '.mjs', '.js', '.css', '/index.ts', '/index.tsx']) {
    const p = base + ext;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

/** Who imports each file (app and lib). */
function importers(root) {
  const files = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'lib'))];
  const by = new Map();
  const re = /(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(re)) {
      const target = resolveImport(root, f, m[1] ?? m[2] ?? m[3]);
      if (!target) continue;
      if (!by.has(target)) by.set(target, new Set());
      by.get(target).add(f);
    }
  }
  return by;
}

/** app/(app)/classes/[id]/units/page.tsx → "classes/*\/units"; null if not a page, layout or route. */
function pageOf(root, file) {
  const rel = path.relative(path.join(root, 'app'), file);
  if (rel.startsWith('..')) return null;
  const m = /^(.*?)(?:^|\/)(page|layout|route|loading|template|error|not-found)\.(tsx?|js)$/.exec(rel);
  if (!m) return null;
  return m[1]
    .split('/')
    .filter((s) => s && !/^\(.*\)$/.test(s))
    .map((s) => (/^\[.*\]$/.test(s) ? '*' : s))
    .join('/');
}

const matches = (page, want) => (want.endsWith('/**') ? page === want.slice(0, -3) || page.startsWith(want.slice(0, -2)) : page === want);
const specKey = (f) => f.replace(/^.*\//, '').replace(/\.spec\.ts$/, '');

export function specsForChanges(root, allSpecs, base = 'main') {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const changed = [
    ...git('diff', '--name-only', mergeBase).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
  return pickSpecs(root, allSpecs, changed);
}

export function pickSpecs(root, allSpecs, changed) {
  const picked = new Set();
  const reasons = [];
  let graph = null;
  for (const f of [...new Set(changed)]) {
    if (/^e2e\/\d\d-.*\.spec\.ts$/.test(f)) {
      if (allSpecs.includes(f)) {
        picked.add(f);
        reasons.push(`${f}: changed`);
      }
      continue;
    }
    if (/^e2e\/.*-snapshots\//.test(f)) continue;
    if (FULL.some((r) => r.test(f))) return { all: true, why: f };
    if (NONE.some((r) => r.test(f))) continue;
    if (!/^(app|lib)\//.test(f) || !SRC.test(f)) return { all: true, why: f };

    graph ??= importers(root);
    // Every page reached from this file.
    const seen = new Set([path.join(root, f)]);
    const queue = [...seen];
    const pages = new Set();
    while (queue.length) {
      const cur = queue.pop();
      const page = pageOf(root, cur);
      if (page !== null) {
        if (/(^|\/)layout\.tsx$/.test(cur)) {
          if (page === '') return { all: true, why: `${f} (used by a layout every page shares)` };
          pages.add(`${page}/**`); // a layout wraps every page inside it
        }
        pages.add(page);
      }
      for (const imp of graph.get(cur) ?? []) {
        if (!seen.has(imp)) {
          seen.add(imp);
          queue.push(imp);
        }
      }
    }
    if (pages.size === 0) {
      if (!existsSync(path.join(root, f))) continue; // deleted, and nothing imported it
      return { all: true, why: `${f} (no page uses it that this can find)` };
    }
    for (const spec of allSpecs) {
      const want = SPEC_PAGES[specKey(spec)];
      if (!want) return { all: true, why: `${spec} has no entry in SPEC_PAGES (e2e/areas.mjs)` };
      const hit = [...pages].some((p) =>
        p.endsWith('/**') ? want.some((w) => matches(w.replace(/\/\*\*$/, ''), p)) : want.some((w) => matches(p, w)),
      );
      if (hit) {
        if (!picked.has(spec)) reasons.push(`${spec}: ${f}`);
        picked.add(spec);
      }
    }
  }
  return { all: false, specs: allSpecs.filter((s) => picked.has(s)), reasons };
}
