import { afterEach, describe, expect, it } from 'vitest';
import { FakeImap } from '../testing/imap-server.js';
import { writeMail } from '../testing/mail.js';
import { encodeFolder, ImapSource } from './imap.js';
import { parseHead, parseMail } from './mime.js';

let server: FakeImap;
afterEach(() => server?.stop());

const login = (port: number, password = 'haslo-aplikacji', username = 'ola@example.com') => ({
  host: '127.0.0.1',
  address: '127.0.0.1',
  port,
  tls: false,
  username,
  password,
});

describe('ImapSource', () => {
  it('reads new messages without changing the folder', async () => {
    server = new FakeImap();
    const csv = 'Data;Kwota\n2026-12-01;-10,00\n';
    server.add(
      writeMail({
        from: 'Bank <wyciagi@bank.example>',
        subject: 'Wyciąg grudzień',
        files: [{ name: 'wyciąg.csv', type: 'text/csv', data: csv }],
      }),
    );
    server.add(writeMail({ from: 'news@bank.example', subject: 'Newsletter' }));
    const port = await server.start();
    const folder = await new ImapSource().open(login(port), 'INBOX');
    expect(folder).toMatchObject({ uidValidity: 7001, exists: 2 });
    expect(await folder.search(0, '2026-01-01')).toEqual([1, 2]);
    expect(await folder.search(2, '2026-01-01')).toEqual([]);
    const heads = await folder.heads([1, 2]);
    expect(heads.map((h) => parseHead(h.header))).toMatchObject([
      { from: 'wyciagi@bank.example', subject: 'Wyciąg grudzień' },
      { from: 'news@bank.example', subject: 'Newsletter' },
    ]);
    const mail = parseMail((await folder.body(1))!);
    expect(mail.attachments.map((a) => [a.name, a.data.toString()])).toEqual([['wyciąg.csv', csv]]);
    await folder.close();
    expect(server.commands.every((c) => /^(EXAMINE|UID SEARCH|UID FETCH|LOGOUT)/.test(c))).toBe(true);
    expect(server.commands.join(' ')).toMatch(/BODY\.PEEK/);
  });

  it('says when the login or folder is wrong', async () => {
    server = new FakeImap();
    const port = await server.start();
    await expect(new ImapSource().open(login(port, 'zle'), 'INBOX')).rejects.toThrow(/loginu albo hasła/);
    await expect(new ImapSource().open(login(port), 'Brak')).rejects.toThrow(/odmówił/);
  });

  it('sends non-ASCII logins as literals', async () => {
    server = new FakeImap('żaneta@example.com', 'hasło');
    const port = await server.start();
    const folder = await new ImapSource().open(login(port, 'hasło', 'żaneta@example.com'), 'INBOX');
    await folder.close();
    expect(server.logins).toEqual(['żaneta@example.com']);
  });

  it('cannot connect to a closed port', async () => {
    server = new FakeImap();
    const port = await server.start();
    await server.stop();
    await expect(new ImapSource().open(login(port), 'INBOX')).rejects.toThrow(/połączyć/);
  });

  it('encodes folder names', () => {
    expect(encodeFolder('Wyciągi')).toBe('Wyci&AQU-gi');
    expect(encodeFolder('A&B')).toBe('A&-B');
  });
});
