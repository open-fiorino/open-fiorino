import { shortMonth } from '../../ui';
import { describe, expect, it } from 'vitest';
import {
  dueName,
  inMonth,
  leaseLeft,
  leasePaid,
  paymentName,
  paymentNote,
  payoutBars,
  payoutText,
  periodLabel,
  rate,
  shareHeading,
  taxLabel,
  until,
} from './model';

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('business model', () => {
  it('names the tax form with its rate', () => {
    expect(taxLabel({ tax: 'scale', lumpRate: null })).toBe('skala podatkowa');
    expect(taxLabel({ tax: 'linear', lumpRate: null })).toBe('podatek liniowy 19%');
    expect(taxLabel({ tax: 'lump', lumpRate: 8.5 })).toBe('ryczałt 8,5%');
    expect(taxLabel({ tax: 'lump', lumpRate: 12 })).toBe('ryczałt 12%');
    expect(taxLabel({ tax: 'lump', lumpRate: null })).toBe('ryczałt');
    expect(rate(5.5)).toBe('5,5%');
  });

  it('names each due date with the month in the genitive', () => {
    expect(dueName({ kind: 'vat', date: '2027-01-25', name: '' })).toBe('VAT do 25 stycznia');
    expect(dueName({ kind: 'pit', date: '2027-01-20', name: '' })).toBe(
      'Zaliczka na podatek dochodowy do 20 stycznia',
    );
    expect(dueName({ kind: 'zus', date: '2026-03-20', name: '' })).toBe('Składki ZUS do 20 marca');
    expect(dueName({ kind: 'lease', date: '2026-10-05', name: 'Auto' })).toBe('Auto do 5 października');
  });

  it('gives payments a short name and what they are for', () => {
    expect(paymentName({ kind: 'pit', name: '' })).toBe('Zaliczka PIT');
    expect(paymentName({ kind: 'lease', name: 'Toyota' })).toBe('Toyota');
    expect(paymentNote({ kind: 'zus', period: '2026-12' })).toBe('Składki za grudzień 2026');
    expect(paymentNote({ kind: 'vat', period: '2026-Q4' })).toBe('Podatek za IV kwartał 2026');
    expect(paymentNote({ kind: 'lease', period: null })).toBe('Rata leasingu');
    expect(paymentNote({ kind: 'zus', period: null })).toBe('Składki');
    expect(paymentNote({ kind: 'pit', period: null })).toBe('Podatek');
    expect(periodLabel('2027-02')).toBe('luty 2027');
  });

  it('names months the ways the page needs', () => {
    expect(inMonth('2026-12')).toBe('w grudniu');
    expect(inMonth('2026-02-14')).toBe('w lutym');
    expect(shortMonth('2026-09-20')).toBe('wrz');
    expect(until('2028-05-15')).toBe('do maja 2028');
  });

  it('says whether the payout fits', () => {
    expect(plain(payoutText(12900, 23089.72, '2026-12'))).toBe(
      'Wypłata do domu w grudniu, 12 900,00 zł, mieści się.',
    );
    expect(plain(payoutText(5000, -2000, '2026-12'))).toBe(
      'Wypłata do domu w grudniu, 5 000,00 zł, jest za duża o 2 000,00 zł.',
    );
    expect(plain(payoutText(1000, -2000, '2026-12'))).toContain('za duża o 1 000,00 zł');
    expect(payoutText(0, 100, '2026-12')).toBe('W grudniu nic jeszcze nie trafiło do domu.');
    expect(plain(payoutText(0, -300, '2026-12'))).toContain('brakuje 300,00 zł');
  });

  it('counts lease installments in Polish', () => {
    expect(leasePaid({ paid: 19, months: 36 })).toBe('19 z 36 rat spłaconych');
    expect(leasePaid({ paid: 0, months: 1 })).toBe('0 z 1 raty spłaconych');
    expect(leaseLeft(17)).toBe('zostało 17 rat');
    expect(leaseLeft(22)).toBe('zostały 22 raty');
    expect(leaseLeft(12)).toBe('zostało 12 rat');
    expect(leaseLeft(1)).toBe('została 1 rata');
    expect(leaseLeft(0)).toBe('spłacony');
  });

  it('draws six months of net revenue with the payouts inside and names the share', () => {
    const h = {
      months: [
        { month: '2026-11', revenue: null, payouts: null },
        { month: '2026-12', revenue: 20_000, payouts: 12_900 },
      ],
      revenue: 20_000,
      payouts: 12_900,
      share: 0.645,
    };
    expect(payoutBars(h, '2026-12')).toEqual([
      { label: 'lis', name: 'listopad 2026', value: null, part: null, pending: false },
      { label: 'gru', name: 'grudzień 2026', value: 20_000, part: 12_900, pending: true },
    ]);
    expect(plain(shareHeading(h))).toBe('Do domu trafia 65% przychodu');
    expect(shareHeading({ ...h, share: null })).toBe('Przychód i wypłaty do domu');
  });
});
