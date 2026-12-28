import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/** `npm run image` in a small repository of its own, with a stand-in for Docker that remembers one image. */
test('an image is made only from a commit, and a version belongs to one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openfiorino-image-'));
  const [bin, repo, calls, label] = ['bin', 'repo', 'calls', 'label'].map((n) => join(dir, n)) as [
    string,
    string,
    string,
    string,
  ];
  try {
    mkdirSync(bin);
    mkdirSync(join(repo, 'scripts'), { recursive: true });
    cpSync('scripts/image.mjs', join(repo, 'scripts/image.mjs'));
    const version = (v: string) => writeFileSync(join(repo, 'package.json'), JSON.stringify({ version: v }));
    writeFileSync(
      join(bin, 'docker'),
      `#!/bin/sh
echo "$@" >> ${calls}
[ "$1" = build ] && exit 0
case "$*" in *openfiorino:0.1.0) [ -e ${label} ] && cat ${label} && exit 0 ;; esac
exit 1
`,
    );
    chmodSync(join(bin, 'docker'), 0o755);
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env['PATH']}`,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Ola',
      GIT_AUTHOR_EMAIL: 'ola@example.com',
      GIT_COMMITTER_NAME: 'Ola',
      GIT_COMMITTER_EMAIL: 'ola@example.com',
    };
    const run = (program: string, ...args: string[]) => {
      const r = spawnSync(program, args, { cwd: repo, env, encoding: 'utf8' });
      return { code: r.status, said: r.stdout + r.stderr };
    };
    const commit = () => {
      run('git', 'add', '-A');
      expect(run('git', 'commit', '-qm', 'chore: a change').code).toBe(0);
      return run('git', 'rev-parse', 'HEAD').said.trim();
    };
    const image = () => run(process.execPath, 'scripts/image.mjs');
    const built = () => existsSync(calls) && readFileSync(calls, 'utf8').includes('build');

    run('git', 'init', '-q');
    version('0.1.0');
    const first = commit();
    writeFileSync(join(repo, 'new.txt'), 'x');
    expect(image()).toMatchObject({ code: 1, said: expect.stringContaining('changes not committed') });
    expect(built()).toBe(false);
    rmSync(join(repo, 'new.txt'));

    expect(image()).toMatchObject({ code: 0, said: expect.stringContaining('openfiorino:0.1.0 is ready') });
    const asked = readFileSync(calls, 'utf8');
    expect(asked).toContain(`--build-arg COMMIT=${first}`);
    expect(asked).toContain(`org.opencontainers.image.revision=${first}`);
    expect(asked).toContain('org.opencontainers.image.version=0.1.0');
    expect(asked).toContain('org.opencontainers.image.licenses=AGPL-3.0-only');

    // The same commit again is nothing new; another commit needs another version.
    writeFileSync(label, `${first}\n`);
    rmSync(calls);
    expect(image()).toMatchObject({
      code: 0,
      said: expect.stringContaining('already made from this commit'),
    });
    writeFileSync(join(repo, 'new.txt'), 'x');
    commit();
    expect(image()).toMatchObject({ code: 1, said: expect.stringContaining('Raise "version"') });
    expect(built()).toBe(false);
    version('0.2.0');
    commit();
    expect(image()).toMatchObject({ code: 0, said: expect.stringContaining('openfiorino:0.2.0 is ready') });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** `scripts/check-tag.mjs`, run before a tag publishes an image. */
test('only a tag equal to the version publishes an image', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const check = (tag: string) => spawnSync(process.execPath, ['scripts/check-tag.mjs', tag]).status;
  expect(check(`v${version}`)).toBe(0);
  for (const tag of [version, `v${version}1`, 'v99.0.0', '']) expect(check(tag), tag).toBe(1);
});

/** `scripts/changelog.mjs`: the notes of a release, and a tag without them is refused. */
test('a release has the part of the changelog about its version, with full addresses', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openfiorino-changelog-'));
  try {
    writeFileSync(
      join(dir, 'CHANGELOG.md'),
      `# Changelog

## Unreleased

- Later

## 0.2.0 (2027-01-31)

- **Jars** ([more](docs/jars.md), [site](https://example.com))

  ![A jar](docs/changes/jar.webp)

## 0.1.0 (2026-12-31)

`,
    );
    const script = join(process.cwd(), 'scripts/changelog.mjs');
    const notes = (version: string) =>
      spawnSync(process.execPath, [script, version], { cwd: dir, encoding: 'utf8' });
    const home = 'open-fiorino/open-fiorino';
    expect(notes('0.2.0')).toMatchObject({
      status: 0,
      stdout: `- **Jars** ([more](https://github.com/${home}/blob/v0.2.0/docs/jars.md), [site](https://example.com))

  ![A jar](https://raw.githubusercontent.com/${home}/v0.2.0/docs/changes/jar.webp)
`,
    });
    // An empty part, a missing one and a beginning of another number.
    for (const version of ['0.1.0', '0.3.0', '0.2', '']) expect(notes(version).status, version).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
