import type { INestApplicationContext } from '@nestjs/common';
import { type Account, Administration } from '../auth/administration.js';
import { CliError, type Command, confirm, YES } from './command.js';
import { table } from './table.js';

/** The account with this e-mail, or an error that names it. */
export async function accountOf(app: INestApplicationContext, email: string): Promise<Account> {
  const found = (await app.get(Administration).accounts()).find(
    (a) => a.email.toLowerCase() === email.trim().toLowerCase(),
  );
  if (!found) throw new CliError(`There is no account with the e-mail ${email}. See: bilans accounts`);
  return found;
}

const when = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : 'never');

export const accounts: Command = {
  name: 'accounts',
  summary: 'Lists the accounts on this server.',
  options: { json: { type: 'boolean' } },
  help: [
    'Lists every account with its home, role, two-step sign-in, access and the last use of a session (UTC).',
    '--json gives the same for a script.',
  ],
  run: async (app, { options }, io) => {
    const list = await app.get(Administration).accounts();
    io.out(
      options['json']
        ? JSON.stringify(list, null, 2)
        : table(
            ['ID', 'E-MAIL', 'NAME', 'HOME', 'ROLE', 'TWO-STEP', 'ACCESS', 'LAST USED'],
            list.map((a) => [
              String(a.id),
              a.email,
              a.name,
              `${a.household} (${a.householdId})`,
              a.role,
              a.twoFactor ? 'on' : 'off',
              a.disabled ? 'withdrawn' : 'yes',
              when(a.lastUsedAt),
            ]),
          ),
    );
  },
};

export const twoFactorOff: Command = {
  name: 'two-factor off',
  summary: 'Turns off two-step sign-in for someone without the phone and the backup codes.',
  takes: ['e-mail'],
  options: YES,
  help: [
    'The backup codes are deleted too. The password and open sessions stay, so the person signs in with the password',
    'alone and can turn two-step sign-in on again. --yes skips the question.',
  ],
  run: async (app, input, io) => {
    const a = await accountOf(app, input.values['e-mail']!);
    if (!a.twoFactor) throw new CliError(`Two-step sign-in of ${a.email} is off already.`);
    await confirm(io, input, `Turn off two-step sign-in of ${a.email} (person ${a.id})?`);
    await app.get(Administration).turnOffTwoFactor(a.id);
    io.out(`Two-step sign-in of ${a.email} is off.`);
  },
};
