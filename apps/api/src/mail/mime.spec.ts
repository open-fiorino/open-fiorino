import { describe, expect, it } from 'vitest';
import { writeMail } from '../testing/mail.js';
import { decodeWords, parseHead, parseMail, parseParams, senderOf } from './mime.js';

describe('mime', () => {
  it('finds attachments in nested parts', () => {
    const inner = writeMail({
      from: 'a@example.com',
      subject: 'x',
      files: [{ name: 'b.csv', type: 'text/csv', data: 'b' }],
    });
    const outer = writeMail({
      from: '"Bank" <wyciagi@bank.example>',
      subject: 'Zażółć',
      files: [
        { name: 'a.pdf', type: 'application/pdf', data: '%PDF' },
        { name: 'fwd.eml', type: 'message/rfc822', data: inner },
      ],
    });
    const m = parseMail(outer);
    expect(m.from).toBe('wyciagi@bank.example');
    expect(m.subject).toBe('Zażółć');
    expect(m.attachments.map((a) => a.name)).toEqual(['a.pdf', 'b.csv']);
  });

  it('decodes header words and parameters', () => {
    expect(decodeWords('=?iso-8859-2?Q?Wyci=B1g?=')).toBe('Wyciąg');
    expect(parseParams("attachment; filename*=utf-8''wyci%C4%85g.csv").params.get('filename')).toBe(
      'wyciąg.csv',
    );
    expect(parseParams('text/csv; name="a/b.csv"').params.get('name')).toBe('a/b.csv');
    expect(senderOf('confirm@XTB.com')).toBe('confirm@xtb.com');
  });

  it('reads crafted long headers in linear time', () => {
    const start = performance.now();
    expect(senderOf('<'.repeat(60_000))).toBe('');
    expect(senderOf('a'.repeat(50_000))).toBe('');
    expect(parseParams('a; b="' + '\\"'.repeat(30_000)).value).toBe('a');
    expect(performance.now() - start).toBeLessThan(200);
    expect(senderOf(`"${'x'.repeat(900)}" <Confirm@xtb.example>`)).toBe('confirm@xtb.example');
  });

  const mail = (...lines: string[]) => parseMail(Buffer.from(lines.join('\r\n'), 'latin1'));
  const part = (head: string[], body: string) => [...head, '', body].join('\r\n');
  const multipart = (boundary: string, parts: string[]) =>
    [
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      ...parts.map((p) => `--${boundary}\r\n${p}`),
      `--${boundary}--`,
    ].join('\r\n');

  it('decodes header words in odd charsets and joins adjacent words', () => {
    expect(decodeWords('=?UTF-8?b?xbvDs8WCdw==?=  =?utf-8?q?_=C5=BC?= x')).toBe('Żółw ż x');
    expect(decodeWords('=? ?Q?caf=C3=A9?=')).toBe('café');
    expect(decodeWords('=?x-unknown?Q?caf=E9?=')).toBe('café');
    expect(decodeWords('=?utf-8*pl?Q?Wyci=C4=85g?=')).toBe('Wyciąg');
    expect(decodeWords('=?utf-8?Q?50=3D_=ZZ?=')).toBe('50= =ZZ');
    expect(decodeWords('plain text')).toBe('plain text');
  });

  it('reads RFC 2231 continuations, encoded or not', () => {
    const name = (h: string) => parseParams(h).params.get('filename');
    expect(name('attachment; filename*0="wyci"; filename*1="ag.csv"')).toBe('wyciag.csv');
    expect(name("attachment; filename*1*=%C4%85g.csv; filename*0*=utf-8''wyci")).toBe('wyciąg.csv');
    expect(name("attachment; filename*0*=iso-8859-2'pl'wyci%B1; filename*1=g.csv")).toBe('wyciąg.csv');
    expect(name('attachment; filename*0="wyci"; filename*1*=%C4%85g')).toBe('wyciąg');
    expect(name('attachment; filename*=%C5%BC.csv')).toBe('ż.csv');
    expect(name("attachment; filename*=''%C5%BC.csv")).toBe('ż.csv');
  });

  it('skips parameters without a value and keeps quoted semicolons', () => {
    const p = parseParams('Text/CSV ; junk;; ; name="a;b.csv"; Size = 12');
    expect(p.value).toBe('text/csv');
    expect([...p.params]).toEqual([
      ['name', 'a;b.csv'],
      ['size', '12'],
    ]);
    expect(parseParams('').value).toBe('');
  });

  it('decodes quoted-printable and plain bodies', () => {
    const m = mail(
      ...multipart('b1', [
        part(
          ['Content-Type: text/csv; name="a.csv"', 'Content-Transfer-Encoding: Quoted-Printable'],
          'Kwota;Opis=\r\n\r\n-12,50;Caf=C3=A9 =3D x_y=ZZ',
        ),
        part(['Content-Type: text/csv; name="b.csv"'], 'raw;data'),
        part(
          [
            'Content-Type: text/csv',
            'Content-Disposition: attachment; filename="c.csv"',
            'Content-Transfer-Encoding: 7bit',
          ],
          'x',
        ),
      ]).split('\r\n'),
    );
    expect(m.attachments.map((a) => [a.name, a.data.toString('utf8')])).toEqual([
      ['a.csv', 'Kwota;Opis\r\n-12,50;Café = x_y=ZZ'],
      ['b.csv', 'raw;data'],
      ['c.csv', 'x'],
    ]);
  });

  it('cleans attachment names', () => {
    const m = mail(
      ...multipart('b2', [
        part([`Content-Type: text/csv; name="../a\\\\b${'x'.repeat(300)}.csv"`], '1'),
        part(['Content-Type: text/csv; name=..\\c.csv'], '2'),
      ]).split('\r\n'),
    );
    expect(m.attachments[0].name).toBe(`.._a_b${'x'.repeat(194)}`);
    expect(m.attachments[1].name).toBe('.._c.csv');
    expect(m.attachments[0].type).toBe('text/csv');
  });

  it('ignores parts without a name, multiparts without a boundary and empty chunks', () => {
    expect(
      mail(...multipart('b3', [part(['Content-Type: text/plain'], 'hi'), '\r\n']).split('\r\n')).attachments,
    ).toEqual([]);
    expect(
      mail('Content-Type: multipart/mixed', '', '--x', 'Content-Type: text/csv; name="a.csv"', '', '1')
        .attachments,
    ).toEqual([]);
  });

  it('stops after eight levels of forwarded messages', () => {
    const nest = (levels: number) => {
      let raw = part(['Content-Type: text/csv; name="deep.csv"'], '1');
      for (let i = 0; i < levels; i++) raw = part(['Content-Type: message/rfc822'], raw);
      return parseMail(Buffer.from(raw)).attachments.length;
    };
    expect(nest(8)).toBe(1);
    expect(nest(9)).toBe(0);
  });

  it('reads a message without a body or the usual headers', () => {
    expect(mail('X-Note: no body here', ': ignored', 'broken line')).toEqual({
      from: '',
      subject: '',
      date: null,
      messageId: '',
      attachments: [],
    });
  });

  it('keeps the first header of a name, unfolds long ones and rejects bad dates', () => {
    const m = mail(
      'From: "Ola"',
      '\t<ola@example.com>',
      'from: other@example.com',
      'Subject: a',
      ' b',
      'Date: someday',
      'Message-ID:  <1@example.com> ',
      '',
      '',
    );
    expect(m).toMatchObject({
      from: 'ola@example.com',
      subject: 'a b',
      date: null,
      messageId: '<1@example.com>',
    });
  });

  it('reads the date across the DST change as UTC', () => {
    expect(parseHead(Buffer.from('Date: Sun, 25 Oct 2026 02:30:00 +0100')).date).toBe(
      '2026-10-25T01:30:00.000Z',
    );
    expect(parseHead(Buffer.from('Date: Sun, 29 Mar 2026 03:30:00 +0200\r\nSubject: x')).date).toBe(
      '2026-03-29T01:30:00.000Z',
    );
  });

  it('finds the sender without angle brackets', () => {
    expect(senderOf('Ola Nowak ola@Example.com, inny')).toBe('ola@example.com');
    expect(senderOf('"Ola" <> <ola@example.com>')).toBe('ola@example.com');
    expect(senderOf('=?utf-8?Q?Ola?= <Ola@example.com')).toBe('ola@example.com');
    expect(senderOf('Ola')).toBe('');
    expect(senderOf('<><><ola@example.com>')).toBe('ola@example.com');
    expect(senderOf(`${'<>'.repeat(30_000)}x`)).toBe('');
  });
});
