import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { relative, resolve } from 'node:path';

/** Code that computes money or reads files: each of these needs this much branch coverage. */
const BRANCHES = 95;
const GUARDED = [
  /^apps\/api\/src\/[^/]+\/engine\.ts$/,
  /^apps\/api\/src\/bank\/parsers\/(?!index\.ts$)[^/]+\.ts$/,
  /^apps\/api\/src\/imports\/(sheets|settle|adapters\/(common|integration|mapped))\.ts$/,
  /^apps\/api\/src\/imports\/adapters\/[^/]+\/(?!index\.ts$)[^/]+\.ts$/,
  /^apps\/api\/src\/mail\/(mime|address)\.ts$/,
  /^apps\/api\/src\/(bank\/balance|investments\/(bonds|mix)|loans\/(payments|payoff)|tax\/relief|prices\/isin|mcp\/months)\.ts$/,
  /^apps\/web\/src\/app\/features\/[^/]+\/[a-z-]*model\.ts$/,
  /^apps\/web\/src\/app\/shell\/search-model\.ts$/,
  /^apps\/web\/src\/app\/ui\/(format|chart\/geometry)\.ts$/,
];

const root = resolve(import.meta.dirname, '..');
const APPS = [
  {
    dir: 'apps/api',
    run: [
      'npx',
      'vitest',
      'run',
      '--coverage.enabled',
      '--coverage.reporter=json-summary',
      '--coverage.reporter=text-summary',
    ],
    summary: 'apps/api/coverage/coverage-summary.json',
  },
  {
    dir: 'apps/web',
    run: [
      'npx',
      'ng',
      'test',
      '--watch=false',
      '--coverage',
      '--coverage-reporters=json-summary',
      '--coverage-reporters=text-summary',
    ],
    summary: 'apps/web/coverage/web/coverage-summary.json',
  },
];

const low = [];
let guarded = 0;
for (const app of APPS) {
  rmSync(resolve(root, app.dir, 'coverage'), { recursive: true, force: true });
  execFileSync(app.run[0], app.run.slice(1), { cwd: resolve(root, app.dir), stdio: 'inherit' });
  const summary = JSON.parse(readFileSync(resolve(root, app.summary), 'utf8'));
  for (const [file, cov] of Object.entries(summary)) {
    const name = relative(root, file);
    if (!GUARDED.some((p) => p.test(name))) continue;
    guarded++;
    if (cov.branches.pct < BRANCHES) low.push(`${name}: ${cov.branches.pct}% of branches`);
  }
}

if (low.length) {
  console.error(`\nBelow ${BRANCHES}% branch coverage:\n${low.join('\n')}`);
  process.exit(1);
}
console.log(`\n${guarded} engines and parsers have at least ${BRANCHES}% branch coverage.`);
