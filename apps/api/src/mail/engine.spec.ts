import { describe, expect, it } from 'vitest';
import {
  fileKind,
  importedDetail,
  LIMITS,
  normalizeSenders,
  plural,
  screenFiles,
  screenHead,
  senderAllowed,
  summarize,
} from './engine.js';

describe('senders', () => {
  it('matches an address exactly and a domain with its subdomains', () => {
    expect(senderAllowed('confirm@xtb.com', ['xtb.com'])).toBe(true);
    expect(senderAllowed('a@mail.xtb.com', ['xtb.com'])).toBe(true);
    expect(senderAllowed('a@notxtb.com', ['xtb.com'])).toBe(false);
    expect(senderAllowed('a@xtb.com.evil.example', ['xtb.com'])).toBe(false);
    expect(senderAllowed('bank@example.com', ['bank@example.com'])).toBe(true);
    expect(senderAllowed('other@example.com', ['bank@example.com'])).toBe(false);
    expect(senderAllowed('', ['xtb.com'])).toBe(false);
    expect(senderAllowed('a@xtb.com', [])).toBe(false);
  });

  it('cleans the list', () => {
    expect(normalizeSenders([' @XTB.com', 'xtb.com', '', 'Bank@Example.com'])).toEqual([
      'xtb.com',
      'bank@example.com',
    ]);
  });
});

describe('limits', () => {
  it('refuses unknown senders and too big messages before the body is read', () => {
    expect(screenHead('spam@example.org', 10, ['xtb.com'])).toMatch(/spoza listy/);
    expect(screenHead('a@xtb.com', LIMITS.maxMessageBytes + 1, ['xtb.com'])).toMatch(/MB/);
    expect(screenHead('a@xtb.com', 10, ['xtb.com'])).toBeNull();
  });

  it('refuses too many or too big files', () => {
    const many = Array.from({ length: LIMITS.maxAttachments + 1 }, (_, i) => ({ name: `${i}.csv`, size: 1 }));
    expect(screenFiles(many)).toMatch(/najwyżej/);
    expect(screenFiles([{ name: 'big.pdf', size: LIMITS.maxAttachmentBytes + 1 }])).toMatch(/big\.pdf/);
    expect(screenFiles([{ name: 'a.csv', size: 100 }])).toBeNull();
  });
});

describe('files', () => {
  it('knows the kinds by name, then by type', () => {
    expect(fileKind('wyciag.CSV', 'application/octet-stream')).toBe('csv');
    expect(fileKind('wyciag.sta', '')).toBe('mt940');
    expect(fileKind('historia.xlsx', '')).toBe('xlsx');
    expect(fileKind('potwierdzenie', 'application/pdf')).toBe('pdf');
    expect(fileKind('logo.png', 'image/png')).toBeNull();
  });

  it('gives a message the most urgent state of its files', () => {
    const f = (status: 'imported' | 'duplicate' | 'password' | 'unrecognized' | 'failed') => ({
      name: 'a',
      kind: 'pdf' as const,
      status,
      detail: status,
    });
    expect(summarize([], 0)).toEqual({ status: 'skipped', reason: 'Bez załączników, pominięty.' });
    expect(summarize([], 2).status).toBe('skipped');
    expect(summarize([f('imported'), f('password')], 0)).toEqual({
      status: 'password',
      reason: 'imported password',
    });
    expect(summarize([f('duplicate'), f('imported')], 0).status).toBe('imported');
    expect(summarize([f('duplicate')], 0).status).toBe('duplicate');
  });

  it('says what a file brought', () => {
    expect(importedDetail('a.csv', 0, 3)).toBe('a.csv: wszystkie operacje już były.');
    expect(importedDetail('a.csv', 1, 0)).toBe('a.csv: dopisano 1 operację.');
    expect(importedDetail('a.csv', 3, 2)).toBe('a.csv: dopisano 3 operacje, 2 już było.');
    expect(plural(12, 'a', 'b', 'c')).toBe('12 c');
    expect(plural(22, 'a', 'b', 'c')).toBe('22 b');
  });
});
