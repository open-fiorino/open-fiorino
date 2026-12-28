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

/** What the register of prices says about flats like the person's, as `POST /api/things/nearby-sales` gives it. */
export interface NearbyAnswer {
  /** The side of the square asked last, in km. */
  km: number;
  /** Null with fewer than ten sales even in the larger square. */
  hint: null | {
    count: number;
    /** Prices per m², moved to today by the index. */
    median: number;
    low: number;
    high: number;
    newest: string;
    indexQuarter: string | null;
  };
  count: number;
  answeredOn: string;
}

const PLACE = /^\s*(\d{1,2}(?:[.,]\d+)?)\s*°?\s*N?\s*(?:[,;]\s*|\s+)(\d{1,3}(?:[.,]\d+)?)\s*°?\s*E?\s*$/i;

/** The point of a place pasted from a map as latitude and longitude, `52.2297, 21.0122`, also with decimal commas. */
export function placeOf(text: string): { lat: number; lon: number } | null {
  const found = PLACE.exec(text);
  if (!found) return null;
  const [lat, lon] = [found[1]!, found[2]!].map((n) => Number(n.replace(',', '.')));
  return { lat: lat!, lon: lon! };
}

/** A point as the place field shows it. */
export const placeText = (lat: number, lon: number) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

/** The value of a flat of `area` m² at the middle price, rounded to a thousand. */
export const nearbyValue = (median: number, area: number) => Math.round((median * area) / 1000) * 1000;
