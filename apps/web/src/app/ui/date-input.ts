import { day, longMonth } from './format';

/** `date` or `month`, also where the browser knows no field of months and makes it a plain one. */
export const dateKind = (el: Element): 'day' | 'month' | null => {
  const type = el.getAttribute('type');
  return type === 'date' ? 'day' : type === 'month' ? 'month' : null;
};
export const isDate = (el: Element) => !!dateKind(el);

/** A day or a month of a field, as the reader writes it. */
export const shownDate = (value: string) => (value.length === 7 ? longMonth(value) : day(value));
