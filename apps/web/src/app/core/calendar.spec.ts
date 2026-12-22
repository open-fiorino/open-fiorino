import { describe, expect, it } from 'vitest';
import { calendarFile } from './calendar';

const now = new Date('2026-12-23T20:00:00Z');
const event = { uid: 'term-2026-12-31', title: 'Wpłaty na IKE; ostatni dzień', day: '2026-12-31', lead: 3 };

describe('calendarFile', () => {
  it('makes an all-day event with a reminder at nine, days ahead', () => {
    const lines = calendarFile(event, now).split('\r\n');
    expect(lines).toContain('UID:term-2026-12-31@openfiorino');
    expect(lines).toContain('DTSTAMP:20261223T200000Z');
    expect(lines).toContain('DTSTART;VALUE=DATE:20261231');
    expect(lines).toContain('DTEND;VALUE=DATE:20270101');
    expect(lines).toContain('SUMMARY:Wpłaty na IKE\\; ostatni dzień');
    expect(lines).toContain('TRIGGER:-PT63H');
    expect(calendarFile({ ...event, lead: 0 }, now)).toContain('TRIGGER:PT9H');
  });
  it('keeps lines within 75 bytes and Polish letters whole', () => {
    const lines = calendarFile({ ...event, title: 'żółć '.repeat(40) }, now).split('\r\n');
    const size = (l: string) => new TextEncoder().encode(l).length;
    expect(Math.max(...lines.map(size))).toBeLessThanOrEqual(75);
    expect(lines.join('\n').replace(/\n /g, '')).toContain('żółć '.repeat(40));
  });
});
