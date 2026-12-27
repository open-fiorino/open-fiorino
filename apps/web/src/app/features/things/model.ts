import { tr } from '../../core/i18n';
import type { Option } from '../../ui';

export type ThingKind = 'home' | 'car' | 'other';

export interface ThingValue {
  date: string;
  value: number;
}

/** A home, a car or another thing of value, as `GET /api/things` gives it. */
export interface Thing {
  id: number;
  kind: ThingKind;
  name: string;
  level: 'full' | 'balance';
  /** Today's value; null before the purchase and after the sale. */
  value: number | null;
  /** The quarter of the index today's value of a home was carried with, like `2026-Q2`. */
  estimate: string | null;
  soldOn: string | null;
  canChange: boolean;
  /** Null when the person sees the thing only by its value. */
  full: null | {
    /** Null: shared by the household. */
    owner: number | null;
    ownerName: string | null;
    boughtOn: string;
    price: number;
    loanId: number | null;
    loanName: string | null;
    values: ThingValue[];
  };
}

export interface ThingList {
  things: Thing[];
  /** The newest quarter of the index of prices of dwellings known to the server. */
  index: string | null;
}

export const KIND_NAMES: Record<ThingKind, string> = {
  home: tr('things.kindHome'),
  car: tr('things.kindCar'),
  other: tr('things.kindOther'),
};

export const KINDS: Option<ThingKind>[] = (['home', 'car', 'other'] as const).map((value) => ({
  value,
  label: KIND_NAMES[value],
}));

/** "Szacunek z indeksu Eurostatu, 2. kwartał 2026" for `2026-Q2`. */
export const estimateText = (quarter: string) =>
  tr('things.estimate', { quarter: Number(quarter.slice(6)), year: quarter.slice(0, 4) });

/** Whose the thing is, or that it belongs to the whole household; empty when not seen in full. */
export function ownerText(t: Thing): string {
  if (!t.full) return '';
  return t.full.owner === null ? tr('things.shared') : (t.full.ownerName ?? '');
}

/** What today's value of things still held adds up to. */
export const heldTotal = (things: Thing[]) =>
  Math.round(things.reduce((sum, t) => sum + (t.value ?? 0), 0) * 100) / 100;
