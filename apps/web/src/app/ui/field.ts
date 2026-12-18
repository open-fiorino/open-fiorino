import {
  ChangeDetectionStrategy,
  Component,
  contentChild,
  Directive,
  ElementRef,
  inject,
  input,
  ViewEncapsulation,
} from '@angular/core';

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
    <div class="box">
      <ng-content />
      <label [attr.for]="control()?.el?.id">{{ label() }}</label>
      @if (suffix()) {
        <span class="suffix" aria-hidden="true">{{ suffix() }}</span>
      }
    </div>
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    } @else if (hint()) {
      <p>{{ hint() }}</p>
    }
  `,
  host: { '[class.invalid]': '!!error()', '[class.has-suffix]': '!!suffix()' },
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
      height: 48px;
      margin: 0;
      padding: 0 14px;
      border: 1px solid var(--field);
      border-radius: 8px;
      outline: 0;
      background: var(--card);
      font-size: 1rem;
      appearance: none;
      transition:
        border-color 0.15s,
        box-shadow 0.15s;
    }
    ui-field textarea.ui-input {
      height: auto;
      min-height: 96px;
      padding: 14px;
      resize: vertical;
    }
    ui-field select.ui-input {
      padding-right: 40px;
      background: var(--card)
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23565B64' stroke-width='2.5' stroke-linecap='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")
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
      top: 24px;
      left: 10px;
      max-width: calc(100% - 28px);
      padding: 0 4px;
      overflow: hidden;
      background: var(--card);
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
      top: 0;
      font-size: 0.75rem;
      font-weight: 600;
    }
    ui-field .suffix {
      position: absolute;
      top: 24px;
      right: 14px;
      color: var(--text-2);
      pointer-events: none;
      transform: translateY(-50%);
    }
    ui-field p {
      margin: 4px 14px 0;
      color: var(--text-2);
      font-size: 0.8125rem;
      line-height: 1.35;
    }
    ui-field p.error {
      color: var(--err);
    }
    ui-field.invalid .ui-input {
      border-color: var(--err);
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
}
