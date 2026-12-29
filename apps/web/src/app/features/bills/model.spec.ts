import { weekday } from '../../ui';
import { describe, expect, it } from 'vitest';
import { hideAmounts } from '../../core/amounts';
import { calendarDays, type CalendarEvent, monthSpans, moveDay, shortAmount, lowest } from './model';

const plain = (s: string) => s.replace(/ /g, ' ');
const event = (date: string, kind: CalendarEvent['kind'], amount: number): CalendarEvent => ({
  date,
  kind,
  name: 'Netflix',
  amount,
  account: null,
  billId: 1,
  loanId: null,
  estimated: false,
  previous: null,
  principal: null,
  interest: null,
});

describe('bills model', () => {
  it('names a day the Polish way', () => {
    expect(weekday('2026-12-27')).toBe('niedziela, 27 grudnia');
    expect(weekday('2027-01-04')).toBe('poniedziałek, 4 stycznia');
  });

  it('shortens amounts to fit under a day', () => {
    expect(shortAmount(-49.99)).toBe('−50');
    expect(shortAmount(12900)).toBe('+12,9 tys.');
    expect(shortAmount(-2650)).toBe('−2,7 tys.');
  });

  it('hides amounts under a day with the rest, keeping their sign', () => {
    hideAmounts(true);
    expect(shortAmount(-12_900)).toBe('−•••');
    expect(shortAmount(50)).toBe('+•••');
    hideAmounts(false);
  });

  it('lays out 30 days with their events and a sentence for each', () => {
    const days = calendarDays('2026-12-23', '2027-01-21', [
      event('2026-12-27', 'payment', 60),
      event('2026-12-27', 'price', 49.99),
      event('2027-01-10', 'income', 12900),
      event('2027-01-10', 'payment', 362),
    ]);
    expect(days).toHaveLength(30);
    const d27 = days.find((d) => d.date === '2026-12-27')!;
    expect(d27).toMatchObject({ kind: 'price', net: -109.99, weekend: true });
    expect(plain(d27.label)).toBe(
      'niedziela, 27 grudnia: Płatność Netflix −60,00 zł, Zmiana ceny Netflix −49,99 zł',
    );
    expect(days.find((d) => d.date === '2027-01-10')).toMatchObject({ kind: 'payment', net: 12538 });
    expect(days.find((d) => d.date === '2026-12-28')!.week).toBe('Pn');
    expect(plain(days[0].label)).toBe('środa, 23 grudnia: brak płatności');
    expect(monthSpans(days)).toEqual([
      { label: 'Grudzień 2026', days: 9 },
      { label: 'Styczeń 2027', days: 21 },
    ]);
  });

  it('gives a month with few days a name that fits above them', () => {
    const left = (from: string) => monthSpans(calendarDays(from, '2027-01-26', []))[0];
    expect(left('2026-12-27')).toEqual({ label: 'Grudzień 2026', days: 5 });
    expect(left('2026-12-28')).toEqual({ label: 'Gru', days: 4 });
    expect(left('2026-12-31')).toEqual({ label: '', days: 1 });
  });

  it('moves between days with the keyboard', () => {
    expect(moveDay(3, 'ArrowRight', 30)).toBe(4);
    expect(moveDay(0, 'ArrowLeft', 30)).toBe(0);
    expect(moveDay(25, 'PageDown', 30)).toBe(29);
    expect(moveDay(10, 'PageUp', 30)).toBe(3);
    expect(moveDay(10, 'Home', 30)).toBe(0);
    expect(moveDay(10, 'End', 30)).toBe(29);
    expect(moveDay(10, 'Enter', 30)).toBeNull();
  });
});

describe('balance forecast', () => {
  it('finds the first lowest day', () => {
    const day = (date: string, likely: number) => ({ date, planned: 0, likely });
    const days = [day('a', 5), day('b', 2), day('c', 2), day('d', 9)];
    expect(lowest({ start: 5, everyday: 0, skipped: 0, days }).date).toBe('b');
  });
});
