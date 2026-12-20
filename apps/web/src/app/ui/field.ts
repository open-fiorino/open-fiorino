import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  ViewEncapsulation,
} from '@angular/core';
import { FORM_STATE } from './form-state';

let next = 0;

/** Marks the native input, select or textarea inside `ui-field`. */
@Directive({
  selector: 'input[uiInput], select[uiInput], textarea[uiInput]',
  host: { class: 'ui-input', placeholder: ' ' },
})
export class UiInput {
  readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  constructor() {
    this.el.id ||= `f${++next}`;
  }
}

/** Form field with a floating label, a hint and an error. Works with every kind of Angular form. */
@Component({
  selector: 'ui-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="box" (input)="touched()" (change)="touched()">
      <ng-content />
      <label [attr.for]="control()?.el?.id">{{ label() }}</label>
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
  host: { '[class.invalid]': '!!problem()', '[class.has-suffix]': '!!suffix()' },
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
    ui-field select.ui-input ~ label,
    ui-field input[type='date'].ui-input ~ label {
      top: 15px;
      font-size: var(--type-xs);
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
  readonly error = input<string | null | undefined>('');
  readonly suffix = input('');
  protected readonly control = contentChild(UiInput);
  private readonly form = inject(FORM_STATE, { optional: true });
  protected readonly problem = computed(
    () => this.error() || this.form?.state().fields()[this.control()?.el.name ?? ''] || '',
  );

  constructor() {
    effect(() => {
      const el = this.control()?.el;
      if (!el) return;
      if (this.problem()) el.setAttribute('aria-invalid', 'true');
      else el.removeAttribute('aria-invalid');
      if (this.problem() || this.hint()) el.setAttribute('aria-describedby', `${el.id}-note`);
      else el.removeAttribute('aria-describedby');
      const first = Object.keys(this.form?.state().fields() ?? {})[0];
      if (this.problem() && first === el.name) el.focus();
    });
  }

  protected touched() {
    this.form?.state().clear(this.control()?.el.name ?? '');
  }
}
