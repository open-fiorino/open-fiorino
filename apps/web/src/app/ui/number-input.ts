import { computed, Directive, ElementRef, forwardRef, inject, signal } from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { amountsHidden } from '../core/amounts';
import { locale, tr } from '../core/i18n';

/** A number, `unclear` when it reads two ways (`1,234` in English), or null when it is no number. */
export type ReadNumber = number | 'unclear' | null;

/** `,` in Polish, `.` in English. */
export const decimalSign = (at = locale()) =>
  new Intl.NumberFormat(at).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';

const GROUPED = { ' ': /^\d{1,3}(?: \d{3})+$/, ',': /^\d{1,3}(?:,\d{3})+$/, '.': /^\d{1,3}(?:\.\d{3})+$/ };

/**
 * What a person typed: what the app shows in either language (`1 234,50 zł`, `1,234.50 zł`, `12,5%`), with a
 * comma or a point as the decimal sign. One sign before exactly three digits is a decimal sign only when it is
 * the decimal sign of the language; otherwise it might separate thousands and the number is `unclear`.
 */
export function readNumber(text: string, decimal = decimalSign()): ReadNumber {
  const s = text
    .replace(/\s+/g, ' ')
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/(z\u0142|pln|%)$/i, '')
    .trim();
  const parts = /^([+-]?) ?(\d[\d ,.]*|[,.]\d+)$/.exec(s);
  if (!parts) return null;
  const sign = parts[1] === '-' ? -1 : 1;
  const body = parts[2]!.trim();
  const comma = body.lastIndexOf(',');
  const point = body.lastIndexOf('.');
  let dec: ',' | '.' | null = comma >= 0 && point >= 0 ? (comma > point ? ',' : '.') : null;
  if (!dec && (comma >= 0 || point >= 0)) {
    const one = comma >= 0 ? ',' : '.';
    const pieces = body.split(one);
    if (pieces.length === 2) {
      if (one !== decimal && pieces[1]!.length === 3 && /^[1-9]\d{0,2}$/.test(pieces[0]!)) return 'unclear';
      dec = one;
    }
  }
  const [whole, fraction = '', ...rest] = dec ? body.split(dec) : [body];
  if (rest.length || !/^\d*$/.test(fraction) || (!whole && !fraction)) return null;
  const groups = [...new Set(whole!.replace(/\d/g, ''))] as (keyof typeof GROUPED)[];
  if (groups.length > 1 || (groups.length === 1 && !GROUPED[groups[0]!].test(whole!))) return null;
  return sign * Number(`${whole!.replace(/\D/g, '') || '0'}.${fraction || '0'}`);
}

/** A number as a field shows it: `1234,5` in Polish, `1234.5` in English, without thousands. */
export const typed = (x: number) => String(x).replace('.', decimalSign());

/** The question for a number that reads two ways: is `1,234` 1234 or 1.234? */
export function unclearQuestion(text: string): string {
  const [whole, part] = text.replace(/[^\d,.]/g, '').split(/[,.]/);
  return tr('ui.unclearNumber', { whole: `${whole}${part}`, part: `${whole}${decimalSign()}${part}` });
}

/** Why the number in a field cannot be saved, or an empty text. `Form` asks it when the form is sent. */
export function numberProblem(el: HTMLInputElement): string {
  const text = el.value.trim();
  if (!text) return el.required ? tr('ui.fillIn') : '';
  const n = readNumber(text);
  if (n === 'unclear') return unclearQuestion(text);
  if (n === null) return tr('ui.enterNumber');
  const min = el.min === '' ? null : Number(el.min);
  const max = el.max === '' ? null : Number(el.max);
  if (min !== null && n < min)
    return min > 0 && min < 1 ? tr('ui.aboveZero') : tr('ui.atLeast', { min: typed(min) });
  if (max !== null && n > max) return tr('ui.atMost', { max: typed(max) });
  const step = el.getAttribute('step') ?? '1';
  if (step === 'any') return '';
  const steps = (n - (min ?? 0)) / Number(step);
  if (Math.abs(steps - Math.round(steps)) > 1e-6)
    return step === '1' ? tr('ui.wholeNumber') : tr('ui.twoDecimals');
  return '';
}

/**
 * A field for an amount, a percent or a count: `<input uiInput uiNumber [(ngModel)]="amount" />`. It takes what
 * the app shows in its language and both decimal signs; the model gets null until the text is a clear number.
 * Outside a `uiForm` show `question()` at the field (`#f="uiNumber"`): a form asks it only when it is sent.
 */
@Directive({
  selector: 'input[uiNumber]',
  exportAs: 'uiNumber',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => UiNumber), multi: true }],
  host: {
    autocomplete: 'off',
    'data-number': '',
    '(input)': 'changed()',
    '(focus)': 'focused.set(true)',
    '(blur)': 'focused.set(false); touched()',
    // While amounts are hidden the text is a blur until the field gets the focus.
    '[style.color]': "veiled() ? 'transparent' : null",
    '[style.text-shadow]': "veiled() ? '0 0 var(--amount-blur) var(--text)' : null",
  },
})
export class UiNumber implements ControlValueAccessor {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  private change: (x: number | null) => void = () => undefined;
  protected touched: () => void = () => undefined;
  /** The question while the text reads two ways, else empty. */
  readonly question = signal('');
  protected readonly focused = signal(false);
  protected readonly veiled = computed(() => amountsHidden() && !this.focused());

  constructor() {
    this.el.inputMode ||= 'decimal';
  }

  writeValue(x: number | null | undefined) {
    if (x === null || x === undefined || Number.isNaN(x)) {
      this.el.value = '';
      this.question.set('');
      return;
    }
    // A value the person is typing stays as typed.
    if (readNumber(this.el.value) === x) return;
    // The question stays while the person still looks at it.
    if (this.question() && this.el === document.activeElement) return;
    this.el.value = typed(x);
    this.question.set('');
  }
  registerOnChange(fn: (x: number | null) => void) {
    this.change = fn;
  }
  registerOnTouched(fn: () => void) {
    this.touched = fn;
  }
  setDisabledState(off: boolean) {
    this.el.disabled = off;
  }
  protected changed() {
    const n = readNumber(this.el.value);
    this.question.set(n === 'unclear' ? unclearQuestion(this.el.value) : '');
    this.change(typeof n === 'number' ? n : null);
  }
}
