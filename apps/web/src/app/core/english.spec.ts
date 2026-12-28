import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoPipe } from '@jsverse/transloco';
import { afterAll, describe, expect, it } from 'vitest';
import { inMonthNamed, money, monthName, monthsOf, plural, shortMonth, span } from '../ui/format';
import { provideTexts, tr, useLanguage } from './i18n';

await useLanguage('en', 'OpenFiorino');

const nb = (s: string) => s.replace(/ /g, ' ');

@Component({
  imports: [TranslocoPipe],
  template: `{{ 'settings.helpAgentQ' | transloco }}|{{ 'core.pageTitle' | transloco: { own: 'Loans' } }}`,
})
class Host {}

afterAll(() => useLanguage('pl'));

describe('English texts', () => {
  it('fill the name of the app from its constant, in code', () => {
    expect(tr('settings.helpAgentQ')).toBe('How do I connect OpenFiorino to an AI agent?');
    expect(tr('core.pageTitle', { own: 'Loans' })).toBe('Loans · OpenFiorino');
  });

  it('fill the name of the app from its constant, in a template', () => {
    TestBed.configureTestingModule({ providers: [provideTexts()] });
    const f = TestBed.createComponent(Host);
    f.detectChanges();
    expect(f.nativeElement.textContent).toBe(
      'How do I connect OpenFiorino to an AI agent?|Loans · OpenFiorino',
    );
  });

  it('count with the English plural', () => {
    const p = (n: number) => nb(plural(n, 'common.monthCount'));
    expect([0, 1, 2, 5, 22].map(p)).toEqual(['0 months', '1 month', '2 months', '5 months', '22 months']);
    expect(nb(plural(1_002, 'common.transactionCount'))).toBe('1,002 transactions');
  });

  it('say a span of years and months', () => {
    expect(nb(span(0))).toBe('0 months');
    expect(nb(span(1))).toBe('1 month');
    expect(nb(span(12))).toBe('1 year');
    expect(nb(span(27))).toBe('2 years and 3 months');
    expect(nb(span(13))).toBe('1 year and 1 month');
  });

  it('name months with their prepositions', () => {
    expect(inMonthNamed(0)).toBe('in January');
    expect(inMonthNamed(8)).toBe('in September');
    expect(monthsOf()).toHaveLength(12);
    expect(monthsOf()[11]).toBe('December');
    expect(tr('business.untilMonth', { name: monthsOf()[0], iso: '2027' })).toBe('until January 2027');
    expect(monthName('2026-05')).toBe('May');
    expect(shortMonth('2026-10-25')).toBe('Oct');
  });

  it('write amounts the British way, with zł after them', () => {
    expect(nb(money(-1234.5))).toBe('−1,234.50 zł');
  });
});
