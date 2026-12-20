import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
    <div role="group" [attr.aria-label]="label()" (scroll)="fade()">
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
      border-radius: var(--radius-s);
      background: var(--sunk);
      scrollbar-width: none;
    }
    /* Soft edges say there is more to scroll to. */
    div.more-left,
    div.more-right {
      mask-image: linear-gradient(
        90deg,
        rgb(0 0 0 / var(--left, 1)),
        #000 36px calc(100% - 36px),
        rgb(0 0 0 / var(--right, 1))
      );
    }
    div.more-left {
      --left: 0.1;
    }
    div.more-right {
      --right: 0.1;
    }
    button {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding: 0 14px;
      border: 0;
      border-radius: var(--radius-xs);
      background: none;
      color: var(--text-2);
      font-size: var(--type-m);
      white-space: nowrap;
    }
    @media (pointer: coarse) {
      button {
        min-height: 44px;
      }
    }
    button:hover {
      color: var(--text);
    }
    button:focus-visible {
      outline-offset: -2px;
    }
    button[aria-pressed='true'] {
      background: var(--card);
      box-shadow: 0 0 0 1px var(--line);
      color: var(--text);
      font-weight: 500;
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

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroy = inject(DestroyRef);

  constructor() {
    // On a narrow screen the chosen option may lie beyond the edge.
    afterRenderEffect(() => {
      this.value();
      this.options();
      const group = this.host.firstElementChild!;
      const on = group.querySelector<HTMLElement>('[aria-pressed=true]');
      if (on) group.scrollLeft = on.offsetLeft - (group.clientWidth - on.offsetWidth) / 2;
    });
    afterNextRender(() => {
      const size = new ResizeObserver(() => this.fade());
      size.observe(this.host);
      for (const b of this.host.querySelectorAll('button')) size.observe(b);
      this.destroy.onDestroy(() => size.disconnect());
    });
  }

  protected fade() {
    const g = this.host.firstElementChild!;
    g.classList.toggle('more-left', g.scrollLeft > 4);
    g.classList.toggle('more-right', g.scrollLeft + g.clientWidth < g.scrollWidth - 4);
  }
}
