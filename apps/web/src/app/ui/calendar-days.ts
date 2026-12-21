/** `YYYY-MM` with a real month. */
export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** `YYYY-MM` plus or minus months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const i = y * 12 + (m - 1) + n;
  return `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`;
}

/** `YYYY-MM-DD` plus or minus days. */
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

export function daysIn(month: string): number {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The same day of another month, or its last one: 31 January and a month is 28 February. */
export function sameDay(day: string, months: number): string {
  const month = addMonths(day.slice(0, 7), months);
  return `${month}-${String(Math.min(Number(day.slice(8)), daysIn(month))).padStart(2, '0')}`;
}

/** Empty places before the first day of a month, when a week starts on `first` (1 is Monday, 7 is Sunday). */
export const placesBefore = (month: string, first: number) =>
  (new Date(`${month}-01T00:00:00Z`).getUTCDay() - first + 7) % 7;

/** The day a week starts on where the reader lives, as their browser says; Monday when it does not know. */
export function firstWeekday(language: string): number {
  try {
    const l = new Intl.Locale(language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    return (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1;
  } catch {
    return 1;
  }
}

/** The nearest value inside the limits; an empty limit is none. Works for days and for months. */
export const within = (value: string, min: string, max: string) =>
  min && value < min ? min : max && value > max ? max : value;

/** Where a panel stands beside its field: under it, or over it when there is more room there, never off the screen. */
export function place(
  field: { left: number; top: number; bottom: number },
  panel: { width: number; height: number },
  screen: { width: number; height: number },
) {
  const gap = 6;
  const edge = 8;
  const under = field.bottom + gap;
  const over = field.top - gap - panel.height;
  const fits = under + panel.height <= screen.height - edge;
  const top = fits || over < edge ? under : over;
  return {
    left: Math.max(edge, Math.min(field.left, screen.width - panel.width - edge)),
    top: Math.max(edge, Math.min(top, screen.height - panel.height - edge)),
  };
}

/** Months from `a` to `b` (`YYYY-MM`); negative when `b` is earlier. */
export const monthsApart = (a: string, b: string) =>
  Number(b.slice(0, 4)) * 12 + Number(b.slice(5, 7)) - Number(a.slice(0, 4)) * 12 - Number(a.slice(5, 7));
