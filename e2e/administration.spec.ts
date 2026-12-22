import { expect, test } from '@playwright/test';
import { codeAt, stepAt } from '../apps/api/src/auth/totp';
import { ownServer } from './own-server';

const PASSWORD = 'correct-horse';

test('accounts of the server are listed, and two-step sign-in is turned off for one of them', async ({
  playwright,
}) => {
  test.setTimeout(90_000);
  const server = await ownServer('administration');
  const person = async (name: string) => {
    const r = await playwright.request.newContext({ baseURL: server.baseURL });
    const email = `${name.toLowerCase()}@example.com`;
    const made = await r.post('/api/auth/register', { data: { email, password: PASSWORD, name } });
    expect(made.ok()).toBe(true);
    return { r, email, id: (await made.json()).id as number };
  };
  try {
    const [ola, jan, ewa] = [await person('Ola'), await person('Jan'), await person('Ewa')];
    await server.sql(
      'UPDATE users SET household_id = (SELECT household_id FROM users WHERE id = $1), disabled_at = now(), role = $3 WHERE id = $2',
      [ola.id, ewa.id, 'viewer'],
    );

    const listed = await server.openfiorino('accounts');
    expect(listed).toMatchObject({ code: 0, err: '' });
    const rows = listed.out.trimEnd().split('\n');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toMatch(/ola@example\.com.*owner\s+password\s+off\s+yes\s+20\d\d-/);
    expect(rows[3]).toMatch(/ewa@example\.com.*viewer\s+password\s+off\s+withdrawn/);
    const json = await server.openfiorino('accounts', '--json');
    expect(json.err).toBe('');
    const all = JSON.parse(json.out);
    expect(all.map((a: { email: string }) => a.email)).toEqual([ola.email, jan.email, ewa.email]);
    expect(Object.keys(all[0]).sort()).toEqual(
      [
        'cutOff',
        'disabled',
        'email',
        'household',
        'householdId',
        'id',
        'lastUsedAt',
        'name',
        'role',
        'twoFactor',
        'ways',
      ].sort(),
    );

    const { secret } = await (await ola.r.post('/api/auth/two-factor/setup')).json();
    const { recoveryCodes } = await (
      await ola.r.post('/api/auth/two-factor/enable', { data: { code: codeAt(secret, stepAt(Date.now())) } })
    ).json();
    const signIn = (code?: string) =>
      ola.r.post('/api/auth/login', { data: { email: ola.email, password: PASSWORD, code } });
    expect(await (await signIn()).json()).toEqual({ twoFactor: true });

    // Nobody to ask, and nobody of that name: nothing changes.
    expect(await server.openfiorino('two-factor', 'off', ola.email)).toMatchObject({ code: 2, out: '' });
    const wrong = await server.openfiorino('two-factor', 'off', 'nikt@example.com', '--yes');
    expect(wrong).toMatchObject({ code: 1, out: '' });
    expect(wrong.err).toContain('There is no account with the e-mail nikt@example.com');
    expect(await (await signIn()).json()).toEqual({ twoFactor: true });

    const off = await server.openfiorino('two-factor', 'off', ola.email.toUpperCase(), '--yes');
    expect(off).toMatchObject({ code: 0, out: 'Two-step sign-in of ola@example.com is off.\n' });
    // The line of the log goes beside the result.
    expect(off.err).toMatch(new RegExp(`person ${ola.id}: two-step sign-in turned off by the administrator`));
    expect(off.out + off.err).not.toMatch(new RegExp([secret, ...recoveryCodes, PASSWORD].join('|')));
    expect(await (await signIn()).json()).toMatchObject({ email: ola.email, twoFactor: false });
    expect(await server.sql('SELECT 1 FROM recovery_codes')).toEqual([]);
    expect((await ola.r.get('/api/auth/me')).ok()).toBe(true);
    expect((await server.openfiorino('two-factor', 'off', ola.email, '--yes')).err).toContain(
      'is off already',
    );
  } finally {
    await server.stop();
  }
});

test('commands do not touch a database of another version', async () => {
  const server = await ownServer('version');
  try {
    await server.sql(`INSERT INTO migrations (name) VALUES ('209901010000_later.sql')`);
    expect(await server.openfiorino('accounts')).toMatchObject({
      code: 1,
      out: '',
      err: expect.stringContaining('newer version of the app'),
    });
    const [last] = await server.sql<{ name: string }>(
      `DELETE FROM migrations WHERE name = (SELECT max(name) FROM migrations WHERE name NOT LIKE '2099%') RETURNING name`,
    );
    expect(last).toBeTruthy();
    expect((await server.openfiorino('accounts')).err).toContain('older version');
    expect(await server.sql('SELECT 1 FROM migrations WHERE name = $1', [last!.name])).toEqual([]);
  } finally {
    await server.stop();
  }
});
