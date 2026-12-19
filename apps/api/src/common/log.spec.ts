import { describe, expect, it } from 'vitest';
import { LOG_VALUE_MAX, logLine, logValue } from './log.js';

describe('logValue', () => {
  it('escapes line breaks and other control characters', () => {
    expect(logValue('AAPL\n[Nest] 1 - LOG fake\r\t\u0000\u001b[31m')).toBe(
      'AAPL\\u000a[Nest] 1 - LOG fake\\u000d\\u0009\\u0000\\u001b[31m',
    );
  });

  it('escapes unicode line separators and direction overrides', () => {
    expect(logValue('a\u2028b\u202ec')).toBe('a\\u2028b\\u202ec');
  });

  it('cuts long values', () => {
    const out = logValue('x'.repeat(500));
    expect(out).toBe('x'.repeat(LOG_VALUE_MAX) + '…');
    expect(logValue('abcdef', 3)).toBe('abc…');
  });

  it('keeps ordinary text and takes the message of an error', () => {
    expect(logValue('Zażółć 😀 PLN')).toBe('Zażółć 😀 PLN');
    expect(logValue(new Error('bad\nthing'))).toBe('bad\\u000athing');
    expect(logValue(undefined)).toBe('undefined');
  });
});

describe('logLine', () => {
  it('cleans only the interpolated values', () => {
    const symbol = 'CDR\n[Nest] 1 - ERROR forged';
    const line = logLine`no prices for ${symbol} (${'WSE'})`;
    expect(line.split('\n')).toHaveLength(1);
    expect(line).toBe('no prices for CDR\\u000a[Nest] 1 - ERROR forged (WSE)');
  });

  it('works without values', () => {
    expect(logLine`plain`).toBe('plain');
  });
});
