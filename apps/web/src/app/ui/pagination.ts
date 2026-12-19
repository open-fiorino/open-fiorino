import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { Button } from './button';
import { Icon } from './icon';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'ui-pagination',
  imports: [TranslocoPipe, Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (total() > pageSize()) {
      <span class="meta num">{{
        'ui.pageRange' | transloco: { first: first(), last: last(), total: total() }
      }}</span>
      <button
        uiButton="secondary"
        [small]="true"
        type="button"
        [attr.aria-label]="'ui.previousPage' | transloco"
        [disabled]="page() <= 1"
        (click)="page.set(page() - 1)"
      >
        <ui-icon name="left" />
      </button>
      <button
        uiButton="secondary"
        [small]="true"
        type="button"
        [attr.aria-label]="'ui.nextPage' | transloco"
        [disabled]="last() >= total()"
        (click)="page.set(page() + 1)"
      >
        <ui-icon name="right" />
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }
    :host:empty {
      display: none;
    }
  `,
})
export class Pagination {
  readonly page = model.required<number>();
  readonly total = input.required<number>();
  readonly pageSize = input.required<number>();
  protected readonly first = computed(() => (this.page() - 1) * this.pageSize() + 1);
  protected readonly last = computed(() => Math.min(this.page() * this.pageSize(), this.total()));
}
