import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RULES = [
  { pattern: /\$any\(/, where: /^apps\/web\//, say: 'use a template reference instead of $any()' },
  {
    pattern: /::ng-deep/,
    where: /^apps\/web\/src\/app\/(?!ui\/)/,
    say: 'style a child through an input or a CSS variable of the ui component',
  },
  {
    pattern: /(eslint|oxlint)-disable|@ts-ignore|@ts-nocheck/,
    where: /./,
    say: 'fix the cause instead of turning the check off',
  },
  { pattern: /\b(test|it|describe)\.only\(|\.fixme\(/, where: /./, say: 'no focused or parked tests' },
  {
    pattern: /<form(?![^>]*\[uiForm\])/,
    where: /^apps\/web\//,
    say: 'a form is <form [uiForm]="form" (submitted)="…">',
  },
  {
    pattern: /\bHttpClient\b/,
    where: /^apps\/web\/src\/app\/(?!core\/api\.ts|app\.config\.ts)/,
    say: 'read through get/getPage and write through Api',
  },
  {
    pattern: /\b(log|Logger)\.(log|warn|error|debug|verbose|fatal)\((?!\s*('[^']*'[,)]|logLine`))/,
    andNext: /\b(log|Logger)\.(log|warn|error|debug|verbose|fatal)\(\s*$/,
    where: /^apps\/api\/src\/(?!.*\.spec\.ts$)/,
    say: 'a log line is a plain literal or logLine`…` from common/log.ts',
  },
];

const files = ['apps', 'e2e', 'scripts'].flatMap((dir) =>
  readdirSync(dir, { recursive: true })
    .map((f) => join(dir, String(f)))
    .filter((f) => /\.(ts|html|css|mjs)$/.test(f) && !/(^|\/)(node_modules|dist)\//.test(f)),
);

const self = 'scripts/check-rules.mjs';
const found = files.flatMap((file) => {
  if (file === self) return [];
  const lines = readFileSync(file, 'utf8').split('\n');
  return RULES.filter((r) => r.where.test(file)).flatMap((r) =>
    lines.flatMap((line, i) =>
      r.pattern.test(r.andNext?.test(line) ? `${line}${lines[i + 1]?.trim() ?? ''}` : line)
        ? [`${file}:${i + 1}: ${r.say}`]
        : [],
    ),
  );
});

if (found.length) {
  console.error(found.join('\n'));
  process.exit(1);
}
