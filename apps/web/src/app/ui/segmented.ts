import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  model,
} from '@angular/core';

export interface Option<T> {
  value: T;
  label: string;
  note?: string;
}

/** A few mutually exclusive choices side by side; scrolls sideways when they do not fit. */
@Component({
  selector: 'ui-segmented',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="group" [attr.aria-label]="label()">
      @for (o of options(); track o.value) {
        <button type="button" [attr.aria-pressed]="o.value === value()" (click)="value.set(o.value)">
          {{ o.label }}
          @if (o.note) {
            <span class="num">{{ o.note }}</span>
          }
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      max-width: 100%;
    }
    div {
      position: relative;
      display: inline-flex;
      gap: 2px;
      max-width: 100%;
      padding: 3px;
      overflow-x: auto;
      border-radius: 14px;
      background: var(--sunk);
      scrollbar-width: none;
    }
    button {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding: 0 14px;
      border: 0;
      border-radius: 11px;
      background: none;
      color: var(--text-2);
      font-size: 0.875rem;
      white-space: nowrap;
    }
    button:hover {
      color: var(--text);
    }
    button:focus-visible {
      outline-offset: -2px;
    }
    button[aria-pressed='true'] {
      background: var(--card);
      box-shadow: 0 1px 2px rgb(19 22 28 / 0.12);
      color: var(--text);
      font-weight: 600;
    }
    span {
      color: var(--text-2);
      font-weight: 400;
    }
  `,
})
export class Segmented<T> {
  readonly options = input.required<Option<T>[]>();
  readonly value = model.required<T>();
  readonly label = input.required<string>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // On a narrow screen the chosen option may lie beyond the edge.
    afterRenderEffect(() => {
      this.value();
      this.options();
      const group = host.firstElementChild!;
      const on = group.querySelector<HTMLElement>('[aria-pressed=true]');
      if (on) group.scrollLeft = on.offsetLeft - (group.clientWidth - on.offsetWidth) / 2;
    });
  }
}
