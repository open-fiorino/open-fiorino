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
    for (const f of ['image.mjs', 'repository.mjs']) cpSync(`scripts/${f}`, join(repo, 'scripts', f));
    const version = (v: string) =>
      writeFileSync(
        join(repo, 'package.json'),
        JSON.stringify({ version: v, repository: 'github:ola/purse' }),
      );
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
    expect(asked).toContain('org.opencontainers.image.source=https://github.com/ola/purse');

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

/** `npm run release` in a small repository of its own. */
test('a release takes what is new in the changelog under a higher number', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openfiorino-release-'));
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Ola',
    GIT_AUTHOR_EMAIL: 'ola@example.com',
    GIT_COMMITTER_NAME: 'Ola',
    GIT_COMMITTER_EMAIL: 'ola@example.com',
  };
  const run = (program: string, ...args: string[]) => {
    const r = spawnSync(program, args, { cwd: dir, env, encoding: 'utf8' });
    return { code: r.status, said: r.stdout + r.stderr };
  };
  const release = (what = '') => run(process.execPath, 'scripts/release.mjs', what);
  const read = (file: string) => readFileSync(join(dir, file), 'utf8');
  const write = (file: string, text: string) => writeFileSync(join(dir, file), text);
  const versions = () => {
    const lock = JSON.parse(read('package-lock.json'));
    return [JSON.parse(read('package.json')).version, lock.version, lock.packages[''].version];
  };
  const add = (line: string) => {
    write('CHANGELOG.md', read('CHANGELOG.md').replace('## Unreleased\n', `## Unreleased\n\n- ${line}\n`));
    expect(run('git', 'commit', '-qam', 'feat: x').code).toBe(0);
  };
  try {
    mkdirSync(join(dir, 'scripts'));
    for (const f of ['release.mjs', 'changelog.mjs', 'repository.mjs'])
      cpSync(`scripts/${f}`, join(dir, 'scripts', f));
    write('package.json', JSON.stringify({ name: 'x', version: '0.1.0', repository: 'github:ola/purse' }));
    write('package-lock.json', JSON.stringify({ version: '0.1.0', packages: { '': { version: '0.1.0' } } }));
    write('CHANGELOG.md', '# Changelog\n\n## Unreleased\n\n- First\n');
    run('git', 'init', '-q');
    run('git', 'add', '-A');
    run('git', 'commit', '-qm', 'chore: start');

    for (const wrong of ['', 'big', 'v0.2.0', '0.0.9']) expect(release(wrong).code, wrong).toBe(1);
    write('package.json', JSON.stringify({ name: 'y', version: '0.1.0', repository: 'github:ola/purse' }));
    expect(release('0.1.0')).toMatchObject({ code: 1, said: expect.stringContaining('not committed') });
    run('git', 'checkout', '-q', 'package.json');

    // The first release takes the number there is; the second time it is taken.
    expect(release('0.1.0')).toMatchObject({ code: 0, said: expect.stringContaining('0.1.0 is ready') });
    expect(versions()).toEqual(['0.1.0', '0.1.0', '0.1.0']);
    expect(read('CHANGELOG.md')).toMatch(
      /^# Changelog\n\n## Unreleased\n\n## 0\.1\.0 \(20\d\d-\d\d-\d\d\)\n\n- First\n$/,
    );
    expect(run('git', 'log', '-1', '--format=%s').said.trim()).toBe('chore: version 0.1.0');
    expect(run('git', 'status', '--porcelain').said).toBe('');
    expect(release('minor')).toMatchObject({ code: 1, said: expect.stringContaining('nothing to release') });

    add('Second');
    expect(release('0.1.0').code).toBe(1);
    for (const [kind, next] of [
      ['patch', '0.1.1'],
      ['minor', '0.2.0'],
      ['major', '1.0.0'],
      ['1.10.0', '1.10.0'],
      ['1.11.0', '1.11.0'],
    ] as const) {
      expect(release(kind).code, kind).toBe(0);
      expect(versions()).toEqual([next, next, next]);
      add(`After ${next}`);
    }
    expect(release('1.9.0').code).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the documents name the repository and the image of package.json', () => {
  const { repository } = JSON.parse(readFileSync('package.json', 'utf8')) as { repository: string };
  const own = repository.replace('github:', '');
  for (const file of ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/image.md']) {
    const text = readFileSync(file, 'utf8');
    const named = [...text.matchAll(/github(?:usercontent)?\.com\/([\w-]+\/open-fiorino)\b/g)].map(
      (m) => m[1],
    );
    expect(named.length, file).toBeGreaterThan(0);
    expect(new Set(named), file).toEqual(new Set([own]));
    const images = [...text.matchAll(/ghcr\.io\/([\w-]+)\//g)].map((m) => m[1]);
    expect(
      images.filter((o) => o !== own.split('/')[0]),
      file,
    ).toEqual([]);
  }
});

test('the Compose file for people differs from ours only in the image', () => {
  const { stdout, status } = spawnSync(process.execPath, ['scripts/compose-image.mjs'], { encoding: 'utf8' });
  expect(status).toBe(0);
  const lines = (text: string) => text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
  const [ours, theirs] = [lines(readFileSync('compose.yml', 'utf8')), lines(stdout)];
  expect(ours.filter((l) => !theirs.includes(l)).map((l) => l.trim())).toEqual([
    'build: .',
    'image: openfiorino:latest',
  ]);
  expect(theirs.filter((l) => !ours.includes(l)).map((l) => l.trim())).toEqual([
    'image: ghcr.io/the-attic-lab/openfiorino:${OPENFIORINO_VERSION:-latest}',
  ]);
});

/** `docker compose config` of both Compose files, away from any `.env` and settings of this shell. */
test('Tailscale comes only with its profile, private unless Funnel is asked for', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openfiorino-compose-'));
  try {
    const image = spawnSync(process.execPath, ['scripts/compose-image.mjs'], { encoding: 'utf8' }).stdout;
    const files = { ours: readFileSync('compose.yml', 'utf8'), image };
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !/^(COMPOSE_|TAILSCALE_|OPENFIORINO_)/.test(k)),
    );
    for (const [name, text] of Object.entries(files)) {
      expect(text, name).not.toMatch(/^\s*configs:/m);
      const file = join(dir, `${name}.yml`);
      writeFileSync(file, text);
      const config = (extra: Record<string, string>, ...args: string[]) => {
        const r = spawnSync('docker', ['compose', '-f', file, 'config', ...args], {
          env: { ...env, ...extra },
          encoding: 'utf8',
        });
        expect(r.status, `${name}: ${r.stderr}`).toBe(0);
        return r.stdout;
      };
      const services = (extra: Record<string, string>) =>
        config(extra, '--services').trim().split('\n').sort();
      expect(services({}), name).toEqual(['app', 'db']);
      expect(services({ COMPOSE_PROFILES: 'tailscale' }), name).toEqual(['app', 'db', 'tailscale']);

      const tailscale = (extra: Record<string, string>) => {
        const all = JSON.parse(config({ COMPOSE_PROFILES: 'tailscale', ...extra }, '--format', 'json')) as {
          services: Record<string, Record<string, unknown>>;
          volumes: Record<string, unknown>;
        };
        const s = all.services['tailscale']!;
        const serve = JSON.parse(
          String((s['environment'] as Record<string, string>)['SERVE']).replaceAll('$$', '$'),
        ) as { AllowFunnel: Record<string, boolean>; Web: Record<string, unknown> };
        return { all, s, serve };
      };
      const { all, s, serve } = tailscale({});
      expect(serve.AllowFunnel, name).toEqual({ '${TS_CERT_DOMAIN}:443': false });
      expect(Object.keys(serve.Web), name).toEqual(['${TS_CERT_DOMAIN}:443']);
      expect(tailscale({ TAILSCALE_FUNNEL: 'true' }).serve.AllowFunnel, name).toEqual({
        '${TS_CERT_DOMAIN}:443': true,
      });
      expect(s['cap_drop'], name).toEqual(['ALL']);
      expect(s['read_only'], name).toBe(true);
      expect(s['ports'], name).toBeUndefined();
      expect(s['volumes'], name).toEqual([
        expect.objectContaining({ type: 'volume', source: 'tailscale', target: '/var/lib/tailscale' }),
      ]);
      expect(Object.keys(all.volumes), name).toContain('tailscale');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** `scripts/changelog.mjs`: the notes of a release; a version without them is not published. */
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
    const home = 'the-attic-lab/open-fiorino';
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
