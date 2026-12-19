import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  forwardRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FORM_STATE, type FormState } from './form-state';
import { Notice } from './notice';

function problem(el: HTMLInputElement): string {
  const v = el.validity;
  if (v.valid) return '';
  if (v.badInput) return el.type === 'date' ? 'Wybierz pełną datę' : 'Wpisz liczbę';
  if (v.valueMissing) return el.type === 'date' ? 'Wybierz datę' : 'Uzupełnij to pole';
  if (v.typeMismatch) return el.type === 'email' ? 'Podaj poprawny adres e-mail' : 'Sprawdź to pole';
  if (v.tooShort) return `Wpisz co najmniej ${el.minLength} znaków`;
  if (v.rangeUnderflow)
    return Number(el.min) > 0 && Number(el.min) < 1 ? 'Wpisz więcej niż zero' : `Najmniej ${el.min}`;
  if (v.rangeOverflow) return `Najwięcej ${el.max}`;
  if (v.stepMismatch) return el.step === '1' ? 'Wpisz liczbę całkowitą' : 'Najwyżej dwa miejsca po przecinku';
  return 'Sprawdź to pole';
}

/**
 * Every form of the app: `<form [uiForm]="state" (submitted)="save()">`. Checks the inputs first and shows
 * each problem at its field; errors from the server land at the field with the same name, the rest below.
 * Put the buttons into `<ui-actions>`; `class="inline"` suits a single field.
 */
@Component({
  selector: 'form[uiForm]',
  imports: [Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: FORM_STATE, useExisting: forwardRef(() => Form) }],
  template: `
    <ng-content />
    @if (rest()) {
      <ui-notice kind="error">{{ rest() }}</ui-notice>
    }
    @if (state().success()) {
      <ui-notice kind="success">{{ state().success() }}</ui-notice>
    }
    <ng-content select="ui-actions" />
  `,
  host: { novalidate: '', '(submit)': 'submit($event)' },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 18px;
      min-width: 0;
    }
    /* One field and its button side by side. */
    :host(.inline) {
      flex-flow: row wrap;
      align-items: flex-start;
      gap: 12px;
    }
    /* Projected children carry the parent's style scope; ::ng-deep is the only way to reach them. */
    :host(.inline) ::ng-deep > ui-field {
      flex: 1 1 220px;
      max-width: 360px;
    }
    :host(.inline) ::ng-deep > ui-actions > button {
      min-height: 54px;
    }
    :host(.inline) > ui-notice {
      order: 1;
      flex: 1 0 100%;
    }
  `,
})
export class Form {
  readonly state = input.required<FormState>({ alias: 'uiForm' });
  readonly submitted = output<void>();
  /** Message that belongs to no visible field. */
  protected readonly rest = signal('');
  private readonly host = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement;

  constructor() {
    effect(() => {
      const s = this.state();
      const fields = s.fields();
      const names = new Set(this.inputs().map((i) => i.name));
      const lost = Object.entries(fields).filter(([name]) => !names.has(name));
      this.rest.set(Object.keys(fields).length ? (lost[0]?.[1] ?? '') : s.message());
    });
  }

  protected submit(e: Event) {
    e.preventDefault();
    if (this.state().busy()) return;
    const found = this.inputs()
      .map((i) => [i.name, problem(i)])
      .filter(([, text]) => text);
    this.state().reset();
    if (!found.length) {
      this.submitted.emit();
      return;
    }
    this.state().fail(found[0][1], Object.fromEntries(found));
  }

  private inputs(): HTMLInputElement[] {
    return [...this.host.querySelectorAll<HTMLInputElement>('.ui-input')];
  }
}
