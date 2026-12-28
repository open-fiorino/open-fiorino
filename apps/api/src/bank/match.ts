import { grosze } from '../common/money.js';

interface Row {
  date: string;
  /** The day of booking, when it differs from the day of the operation. */
  booked?: string | null;
  amount: number;
  fingerprint: string;
  occurrence: number;
  /** Number the bank gave it, when the row came from the bank itself. */
  ref?: string | null;
}

/** A row on its way to an account. */
export interface Coming extends Row {
  formerFingerprint?: string;
  formerOccurrence?: number;
}

/** A row the account has, or had before a person removed it (`id` null). */
export interface Held extends Omit<Row, 'date'> {
  id: number | null;
  /** Null for a row removed before days were kept. */
  date: string | null;
  synced: boolean;
  /** Typed by a person: never taken for a row of the bank. */
  manual: boolean;
}

export interface Matched {
  /** The row it is; null for a new one. */
  held: Held | null;
  occurrence: number;
  /** A new row that surely repeats nothing, though another of that day has the same amount. */
  distinct: boolean;
}

const keyOf = (fingerprint: string, occurrence: number) => `${fingerprint}:${occurrence}`;
const daysOf = (r: { date: string | null; booked?: string | null }) =>
  [r.date, r.booked].filter((d): d is string => !!d);

/**
 * Finds the rows an account already has, each at most once, so two equal payments of a day stay two. First by the
 * number the bank gave, then by the text (`fingerprint`), then by the day and the amount. The last is only between a file
 * and the bank, which describe one payment in different words: two files, or two numbers of the bank, are never joined so.
 */
export function matchRows(coming: Coming[], held: Held[], fromBank: boolean): Matched[] {
  const real = held.filter((h) => !h.manual);
  const used = new Set<Held>();
  const found: (Held | null)[] = coming.map(() => null);
  const pass = (find: (r: Coming) => Held | undefined) =>
    coming.forEach((r, i) => {
      if (found[i]) return;
      const h = find(r);
      if (!h) return;
      found[i] = h;
      used.add(h);
    });

  const byRef = grouped(real, (h) => (h.ref ? [`${h.ref} ${grosze(h.amount)}`] : []));
  pass((r) => (r.ref ? byRef.get(`${r.ref} ${grosze(r.amount)}`)?.find((h) => !used.has(h)) : undefined));

  const byText = new Map(real.map((h) => [keyOf(h.fingerprint, h.occurrence), h]));
  pass((r) => {
    const h =
      byText.get(keyOf(r.fingerprint, r.occurrence)) ??
      (r.formerFingerprint && byText.get(keyOf(r.formerFingerprint, r.formerOccurrence!)));
    // The number may have already shown that it is another payment with the same text.
    return h && !(fromBank && used.has(h)) ? h : undefined;
  });

  const open = real.filter((h) => fromBank || h.synced);
  const byDay = grouped(open, (h) => daysOf(h).map((d) => `${d} ${grosze(h.amount)}`));
  const free = (r: Coming, d: string) =>
    byDay.get(`${d} ${grosze(r.amount)}`)?.filter((h) => !used.has(h) && !(h.ref && r.ref)) ?? [];
  pass((r) => free(r, r.date).find((h) => h.date === r.date));
  pass((r) =>
    daysOf(r)
      .flatMap((d) => free(r, d))
      .at(0),
  );

  const taken = new Set(real.map((h) => keyOf(h.fingerprint, h.occurrence)));
  const same = grouped(held, (h) => (h.date && h.id !== null ? [`${h.date} ${grosze(h.amount)}`] : []));
  return coming.map((r, i) => {
    let { occurrence } = r;
    if (found[i]) return { held: found[i], occurrence, distinct: false };
    while (taken.has(keyOf(r.fingerprint, occurrence))) occurrence++;
    taken.add(keyOf(r.fingerprint, occurrence));
    const others = same.get(`${r.date} ${grosze(r.amount)}`) ?? [];
    const distinct =
      others.length > 0 && others.every((h) => !h.manual) && (fromBank || others.some((h) => h.synced));
    return { held: null, occurrence, distinct };
  });
}

function grouped(rows: Held[], keys: (h: Held) => string[]): Map<string, Held[]> {
  const out = new Map<string, Held[]>();
  for (const h of rows) for (const k of keys(h)) out.set(k, [...(out.get(k) ?? []), h]);
  return out;
}
