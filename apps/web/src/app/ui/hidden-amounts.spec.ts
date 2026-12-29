import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AMOUNT_END,
  AMOUNT_START,
  amountsHidden,
  hideAmounts,
  shownAnswer,
  shownText,
} from '../core/amounts';
import { useLanguage } from '../core/i18n';
import {
  money,
  MoneyPipe,
  note,
  NotePipe,
  percent,
  quantity,
  QuantityPipe,
  quote,
  QuotePipe,
  short,
  shortQuote,
} from './format';

const nb = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
const marked = (x: string) => `${AMOUNT_START}${x}${AMOUNT_END}`;

afterEach(async () => {
  hideAmounts(false);
  await useLanguage('pl');
});

describe('hidden amounts', () => {
  it('are kept on the device', () => {
    hideAmounts(true);
    expect(amountsHidden()).toBe(true);
    expect(localStorage.getItem('openfiorino.amounts')).toBe('hidden');
    hideAmounts(false);
    expect(localStorage.getItem('openfiorino.amounts')).toBeNull();
  });

  it('turn every amount into one mark with its sign and currency', () => {
    hideAmounts(true);
    expect(nb(money(1234.5))).toBe('••• zł');
    expect(nb(money(0.5))).toBe('••• zł');
    expect(nb(money(-1234567.89))).toBe('−••• zł');
    expect(nb(money(12, { sign: true, currency: 'EUR' }))).toBe('+••• EUR');
    expect(nb(money(-12, { sign: true, currency: 'USD', digits: 0 }))).toBe('−••• USD');
    expect(nb(money(0, { sign: true }))).toBe('••• zł');
  });

  it('show amounts as before when shown', () => {
    expect(nb(money(1234.5))).toBe('1 234,50 zł');
    expect(nb(money(-12, { sign: true, currency: 'USD' }))).toBe('−12,00 USD');
    expect(nb(short(120_000))).toBe('120 tys.');
    expect(quantity(12.5)).toBe('12,5');
    expect(note('OPEN BUY 10 @ 100.00')).toBe('OPEN BUY 10 @ 100.00');
  });

  it('hide the short form of axes and quantities', () => {
    hideAmounts(true);
    expect(short(120_000)).toBe('•••');
    expect(short(-12_340)).toBe('−•••');
    expect(short(0)).toBe('•••');
    expect(quantity(1234.5678)).toBe('•••');
  });

  it('keep public numbers: quotes, their axes and percentages', () => {
    hideAmounts(true);
    expect(nb(quote(95.5))).toBe('95,50 zł');
    expect(nb(quote(-1.25, { currency: 'USD', digits: 1 }))).toBe('−1,3 USD');
    expect(nb(shortQuote(120_000))).toBe('120 tys.');
    expect(percent(0.064, { sign: true })).toBe('+6,4%');
  });

  it('hide the numbers of a note from a file', () => {
    hideAmounts(true);
    expect(note('OPEN BUY 1 234.5678 @ 100.00')).toBe('OPEN BUY ••• @ •••');
    expect(note('Blik')).toBe('Blik');
  });

  it('speak English the same way', async () => {
    await useLanguage('en', 'OpenFiorino', 'en-GB');
    expect(nb(money(1234.5))).toBe('1,234.50 zł');
    expect(nb(short(120_000))).toBe('120k');
    hideAmounts(true);
    expect(nb(money(-1234.5, { currency: 'EUR' }))).toBe('−••• EUR');
    expect(nb(money(1234.5))).toBe('••• zł');
    expect(short(120_000)).toBe('•••');
    expect(quantity(3)).toBe('•••');
  });
});

describe('sentences of the server', () => {
  it('show their marked amounts or the mark', () => {
    const text = `Płatność Prąd: ${marked('1 234,50')} zł, jutro; zwrot ${marked('−12,00')} zł`;
    expect(shownText(text, false)).toBe('Płatność Prąd: 1 234,50 zł, jutro; zwrot −12,00 zł');
    expect(shownText(text, true)).toBe('Płatność Prąd: ••• zł, jutro; zwrot −••• zł');
  });

  it('are found anywhere in an answer, which stays the same without marks', () => {
    const plain = { items: [{ text: 'Bez kwot', n: 1 }], at: null };
    expect(shownAnswer(plain, true)).toBe(plain);
    expect(shownAnswer(undefined, true)).toBeUndefined();
    const answer = { items: [{ text: `Za dużo o ${marked('5,00')} zł`, n: 1, on: true }], at: null };
    expect(shownAnswer(answer, true)).toEqual({
      items: [{ text: 'Za dużo o ••• zł', n: 1, on: true }],
      at: null,
    });
    expect(shownAnswer(answer, false).items[0]!.text).toBe('Za dużo o 5,00 zł');
    expect(shownAnswer([marked('1')], true)).toEqual(['•••']);
  });
});

@Component({
  imports: [MoneyPipe, QuantityPipe, QuotePipe, NotePipe],
  template: `{{ value() | money }} | {{ value() | qty }} | {{ value() | quote }} | {{ 'BUY 5' | note }}`,
})
class Shown {
  readonly value = signal(12.5);
}

describe('pipes', () => {
  it('follow the choice without a change of their value', async () => {
    const fixture = TestBed.createComponent(Shown);
    await fixture.whenStable();
    expect(nb(fixture.nativeElement.textContent)).toBe('12,50 zł | 12,5 | 12,50 zł | BUY 5');
    hideAmounts(true);
    fixture.detectChanges();
    expect(nb(fixture.nativeElement.textContent)).toBe('••• zł | ••• | 12,50 zł | BUY •••');
  });
});
