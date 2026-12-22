import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, DayPipe, Form, Meter, MoneyPipe, Pill, Stat, Stats } from '../../ui';
import { type Lease, leaseLeft, leasePaid, until } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** One lease: installments paid, what is left and the buyout; removal for those who may change it. */
@Component({
  selector: 'app-lease-item',
  imports: [TranslocoPipe, Stats, Actions, Button, DayPipe, Form, Meter, MoneyPipe, Pill, Stat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let l = lease();
    <header>
      <h3>{{ l.name }}</h3>
      <p class="meta">{{ lead() }}</p>
    </header>
    <p class="progress">
      <strong class="num">{{ paidText() }}</strong>
      <ui-pill [kind]="l.left ? 'neutral' : 'ok'">{{ leftText() }}</ui-pill>
    </p>
    <ui-meter [parts]="[{ share: l.months ? l.paid / l.months : 0 }]" />
    <ui-stats>
      <ui-stat
        [label]="'business.installmentNet' | transloco"
        [note]="l.next ? ('business.nextInstallment' | transloco: { next: (l.next | day) }) : ''"
        >{{ l.installment | money }}</ui-stat
      >
      <ui-stat [label]="'business.leftNet' | transloco">{{ l.rest | money }}</ui-stat>
      <ui-stat [label]="'business.buyout' | transloco">{{ l.buyout | money }}</ui-stat>
    </ui-stats>
    @if (canChange()) {
      <form [uiForm]="form" (submitted)="remove()">
        <ui-actions>
          @if (confirming()) {
            <button uiButton="danger" [small]="true" [busy]="form.busy()">
              {{ 'business.confirmRemoveLease' | transloco }}
            </button>
            <button uiButton="link" [small]="true" type="button" (click)="confirming.set(false)">
              {{ 'common.cancel' | transloco }}
            </button>
          } @else {
            <button
              uiButton="link"
              [small]="true"
              type="button"
              [attr.aria-label]="'business.removeLeaseOf' | transloco: { name: l.name }"
              (click)="confirming.set(true)"
            >
              {{ 'business.removeLease' | transloco }}
            </button>
          }
        </ui-actions>
      </form>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    h3 {
      overflow-wrap: anywhere;
    }
    /* Millions with grosze. */
    ui-stats {
      --stat-min: 170px;
    }
    .progress {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 12px;
    }
    .progress strong {
      font-size: var(--type-xl);
    }
  `,
})
export class LeaseItem {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly lease = input.required<Lease>();
  readonly businessId = input.required<number>();
  readonly canChange = input(false);
  readonly removed = output<string>();

  protected readonly confirming = signal(false);
  protected readonly paidText = computed(() => leasePaid(this.lease()));
  protected readonly leftText = computed(() => leaseLeft(this.lease().left));
  protected readonly lead = computed(() => {
    const l = this.lease();
    return [l.lessor, until(l.end)].filter(Boolean).join(', ');
  });

  protected async remove() {
    const l = this.lease();
    if (!(await this.form.run(() => this.api.delete(`businesses/${this.businessId()}/leases/${l.id}`))))
      return;
    this.removed.emit(tr('business.leaseRemoved', { name: l.name }));
  }
}
