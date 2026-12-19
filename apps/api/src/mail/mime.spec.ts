import { describe, expect, it } from 'vitest';
import { writeMail } from '../testing/mail.js';
import { decodeWords, parseMail, parseParams, senderOf } from './mime.js';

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
});
