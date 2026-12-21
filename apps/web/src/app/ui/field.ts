import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  DestroyRef,
  Directive,
  type DoCheck,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Calendar } from './calendar';
import { place } from './calendar-days';
import { dateKind, shownDate } from './date-input';
import { FORM_STATE } from './form-state';
import { Icon } from './icon';

let next = 0;

/** Marks the native input, select or textarea inside `ui-field`. */
@Directive({
  selector: 'input[uiInput], select[uiInput], textarea[uiInput]',
  host: { class: 'ui-input', '[attr.placeholder]': 'example()' },
})
export class UiInput implements DoCheck {
  readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  constructor() {
    this.el.id ||= `f${++next}`;
  }
  /** What a field of a day or a month holds; nothing in other fields. */
  readonly kind = dateKind(this.el);
  readonly date = signal('');
  /** Stands in the empty field; a space keeps the label in its place there. */
  readonly example = signal(' ');
  ngDoCheck() {
    if (this.kind) this.date.set(this.el.value);
  }
}

/**
 * Form field with a floating label, a hint and an error. Works with every kind of Angular form.
 * A field of a day or a month (`type="date"`, `type="month"`) shows it as the rest of the app does and opens our calendar;
 * the browser's own one never shows. Typing works as in any such field.
 */
@Component({
  selector: 'ui-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="box" (input)="touched()" (change)="touched()">
      <ng-content />
      <label [attr.for]="control()?.el?.id" [id]="control()?.el?.id + '-label'">{{ label() }}</label>
      @if (control()?.kind; as kind) {
        <span class="shown" aria-hidden="true">{{ shown() }}</span>
        <button
          #opener
          type="button"
          class="opener"
          aria-haspopup="dialog"
          [attr.popovertarget]="control()!.el.id + '-panel'"
          [attr.aria-label]="'ui.showCalendar' | transloco"
          [attr.aria-describedby]="control()!.el.id + '-label'"
          [disabled]="control()!.el.disabled"
        >
          <ui-icon name="calendar" [size]="20" />
        </button>
        <div
          #panel
          class="calendar"
          popover
          role="dialog"
          [id]="control()!.el.id + '-panel'"
          [attr.aria-label]="(kind === 'day' ? 'ui.pickDate' : 'ui.pickMonth') | transloco"
          (beforetoggle)="toggle($event)"
          (toggle)="opened($event)"
        >
          @if (open(); as limits) {
            <ui-calendar
              [kind]="kind"
              [value]="control()!.date()"
              [min]="limits.min"
              [max]="limits.max"
              [clearable]="!limits.required"
              (pick)="pick($event)"
            />
          }
        </div>
      }
      @if (suffix()) {
        <span class="suffix" aria-hidden="true">{{ suffix() }}</span>
      }
    </div>
    @if (problem()) {
      <p class="error" [id]="control()?.el?.id + '-note'">{{ problem() }}</p>
    } @else if (hint()) {
      <p [id]="control()?.el?.id + '-note'">{{ hint() }}</p>
    }
  `,
  imports: [Calendar, Icon, TranslocoPipe],
  host: {
    '[class.invalid]': '!!problem()',
    '[class.has-example]': '!!example()',
    '[class.has-suffix]': '!!suffix()',
    '[class.has-date]': '!!control()?.kind',
    '[class.blank]': '!!control()?.kind && !control()!.date()',
    '(keydown)': 'key($event)',
  },
  encapsulation: ViewEncapsulation.None,
  styles: `
    ui-field {
      display: block;
      min-width: 0;
    }
    ui-field .box {
      position: relative;
    }
    ui-field .ui-input {
      display: block;
      width: 100%;
      height: 54px;
      margin: 0;
      padding: 20px 14px 5px;
      border: 1px solid var(--field);
      border-radius: var(--radius-s);
      outline: 0;
      background: var(--card);
      font-size: var(--type-base);
      appearance: none;
      transition:
        border-color 0.15s,
        box-shadow 0.15s;
    }
    ui-field input[type='number'].ui-input {
      appearance: textfield;
    }
    ui-field .ui-input::-webkit-inner-spin-button,
    ui-field .ui-input::-webkit-search-cancel-button {
      display: none;
    }
    ui-field textarea.ui-input {
      height: auto;
      min-height: 104px;
      padding: 26px 14px 12px;
      resize: vertical;
    }
    /* Text that scrolls under the label of a textarea stays hidden behind it. */
    ui-field textarea.ui-input ~ label {
      width: calc(100% - 30px);
      padding-block: 3px;
      background: var(--card);
    }
    ui-field select.ui-input {
      padding-right: 40px;
      background: var(--card)
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2364615A' stroke-width='2.5' stroke-linecap='round'%3E%3Cpath d='M5.5 9.1L7.4 11.4 8.7 13.2 10.3 14.7 11.7 15.4 12.8 14.8 14.3 13.4 16.8 11.1 18.7 9.2'/%3E%3C/svg%3E")
        no-repeat right 14px center;
      cursor: pointer;
    }
    ui-field .ui-input::placeholder {
      color: transparent;
    }
    ui-field.has-example .ui-input::placeholder {
      color: var(--text-2);
    }
    ui-field .ui-input:hover {
      border-color: var(--control);
    }
    ui-field .ui-input:focus {
      border-color: var(--focus);
      box-shadow: 0 0 0 1px var(--focus);
    }
    ui-field .ui-input:disabled {
      border-color: var(--line);
      background-color: var(--sunk);
      color: var(--control);
    }
    ui-field.has-suffix .ui-input {
      padding-right: 52px;
    }
    ui-field label {
      position: absolute;
      top: 27px;
      left: 15px;
      max-width: calc(100% - 30px);
      overflow: hidden;
      color: var(--text-2);
      line-height: 1.2;
      text-overflow: ellipsis;
      white-space: nowrap;
      pointer-events: none;
      transform: translateY(-50%);
      transition:
        top 0.15s,
        font-size 0.15s;
    }
    ui-field .ui-input:focus ~ label,
    ui-field .ui-input:not(:placeholder-shown) ~ label,
    ui-field.has-example .ui-input ~ label,
    ui-field select.ui-input ~ label,
    ui-field.has-date .ui-input ~ label {
      top: 15px;
      font-size: var(--type-xs);
    }
    /* A day or a month: our own words over the field, until it is typed into. */
    ui-field.has-date .ui-input {
      padding-right: 48px;
    }
    ui-field.has-date .ui-input::-webkit-calendar-picker-indicator {
      display: none;
    }
    ui-field.has-date .ui-input:not(:focus) {
      color: transparent;
    }
    ui-field.has-date .shown {
      position: absolute;
      top: 21px;
      left: 15px;
      right: 48px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      line-height: 1.5;
      pointer-events: none;
    }
    ui-field.has-date .ui-input:disabled ~ .shown {
      color: var(--control);
    }
    ui-field.has-date .ui-input:focus ~ .shown {
      display: none;
    }
    ui-field.blank .ui-input:not(:focus) ~ label {
      top: 27px !important;
      font-size: inherit !important;
    }
    ui-field .opener {
      position: absolute;
      top: 1px;
      right: 1px;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      width: 46px;
      height: 52px;
      padding: 0 13px 0 0;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text-2);
    }
    ui-field .opener:hover {
      color: var(--text);
    }
    /* A finger, and browsers that open a calendar of their own on a click: the whole field opens ours. */
    @media (pointer: coarse) {
      ui-field .opener {
        width: calc(100% - 2px);
      }
    }
    @supports (-moz-appearance: none) or (font: -apple-system-body) {
      ui-field .opener {
        width: calc(100% - 2px);
      }
    }
    ui-field .calendar {
      position: fixed;
      inset: auto;
      width: 300px;
      max-width: calc(100vw - 16px);
      margin: 0;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      color: var(--text);
      box-shadow: 0 8px 24px rgb(6 27 49 / 0.14);
    }
    ui-field .suffix {
      position: absolute;
      top: 27px;
      right: 14px;
      color: var(--text-2);
      pointer-events: none;
      transform: translateY(-50%);
    }
    ui-field p {
      margin: 4px 14px 0;
      color: var(--text-2);
      font-size: var(--type-s);
      line-height: 1.35;
    }
    ui-field p.error {
      color: var(--err);
    }
    ui-field.invalid .ui-input {
      border-color: var(--err);
    }
    ui-field.invalid .ui-input:focus {
      border-color: var(--err);
      box-shadow: 0 0 0 1px var(--err);
    }
    ui-field.invalid label {
      color: var(--err);
    }
  `,
})
export class Field {
  readonly label = input.required<string>();
  readonly hint = input('');
  /** Stands in the empty field, such as "imap.example.com". */
  readonly example = input('');
  readonly error = input<string | null | undefined>('');
  readonly suffix = input('');
  protected readonly control = contentChild(UiInput);
  private readonly form = inject(FORM_STATE, { optional: true });
  protected readonly problem = computed(
    () => this.error() || this.form?.state().fields()[this.control()?.el.name ?? ''] || '',
  );

  constructor() {
    effect(() => this.control()?.example.set(this.example() || ' '));
    inject(DestroyRef).onDestroy(() => this.unfollow());
    effect(() => {
      const el = this.control()?.el;
      if (!el) return;
      if (this.problem()) el.setAttribute('aria-invalid', 'true');
      else el.removeAttribute('aria-invalid');
      if (this.problem() || this.hint()) el.setAttribute('aria-describedby', `${el.id}-note`);
      else el.removeAttribute('aria-describedby');
      const first = Object.keys(this.form?.state().fields() ?? {})[0];
      if (this.problem() && first === el.name) this.focus(el);
    });
  }

  /** With a finger the focus goes to our button, or a phone would open its own calendar. */
  private focus(el: HTMLElement) {
    const button = matchMedia('(pointer: coarse)').matches && this.opener()?.nativeElement;
    (button || el).focus();
  }

  private readonly opener = viewChild<ElementRef<HTMLButtonElement>>('opener');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly calendar = viewChild(Calendar);
  /** The limits of the field, read each time the calendar opens. */
  protected readonly open = signal<{ min: string; max: string; required: boolean } | null>(null);
  protected readonly shown = computed(() => {
    const value = this.control()?.date();
    return value ? shownDate(value) : '';
  });

  protected toggle(e: Event) {
    const el = this.control()!.el;
    const { min, max, required } = el;
    this.open.set((e as ToggleEvent).newState === 'open' ? { min, max, required } : null);
  }

  protected opened(e: Event) {
    const follow = () => this.stand();
    if ((e as ToggleEvent).newState === 'open') {
      this.stand();
      this.calendar()?.open();
      addEventListener('scroll', (this.follow = follow), { capture: true, passive: true });
      addEventListener('resize', this.follow);
    } else this.unfollow();
  }
  private follow?: () => void;
  private unfollow() {
    if (!this.follow) return;
    removeEventListener('scroll', this.follow, { capture: true });
    removeEventListener('resize', this.follow);
    this.follow = undefined;
  }

  private stand() {
    const panel = this.panel()?.nativeElement;
    if (!panel) return;
    const at = place(this.control()!.el.getBoundingClientRect(), panel.getBoundingClientRect(), {
      width: document.documentElement.clientWidth,
      height: innerHeight,
    });
    panel.style.left = `${at.left}px`;
    panel.style.top = `${at.top}px`;
  }

  protected pick(value: string) {
    const el = this.control()!.el;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    this.panel()?.nativeElement.hidePopover();
  }

  /** The keys that open the calendar of a browser open ours. */
  protected key(e: KeyboardEvent) {
    const own = e.key === ' ' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown');
    const c = this.control();
    if (!own || !c?.kind || e.target !== c.el) return;
    e.preventDefault();
    this.panel()?.nativeElement.showPopover();
  }

  protected touched() {
    this.control()?.ngDoCheck();
    this.form?.state().clear(this.control()?.el.name ?? '');
  }
}
