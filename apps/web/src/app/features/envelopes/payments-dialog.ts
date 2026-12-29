import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Actions, Button, DayPipe, Details, Dialog, Icon, money, MoneyPipe } from '../../ui';
import { ShopKinds } from './shop-kinds';
import { type FixedView, fromSpendingOnly, type PaymentView } from './model';

/** Regular payments of a month: what is paid, what still waits, and how a changing one compares with the usual. */
@Component({
  selector: 'app-payments-dialog',
  imports: [
    ShopKinds,
    Actions,
    Button,
    DayPipe,
    Details,
    Dialog,
    Icon,
    MoneyPipe,
    NgTemplateOutlet,
    RouterLink,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (fixed(); as f) {
      <ui-dialog [heading]="'envelopes.fixed' | transloco" [(open)]="open">
        <div>
          <strong class="big num"
            >{{ f.estimated ? ('envelopes.about' | transloco) : '' }}{{ f.amount | money }}</strong
          >
          <span class="meta">{{ 'envelopes.sumsItself' | transloco }}</span>
        </div>
        @if (f.items.length || f.other.count) {
          <ul>
            @for (p of f.items; track p.id) {
              <li>
                @if (p.billId !== null && canWrite()) {
                  <button type="button" (click)="edit.emit(p)">
                    <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: p }" />
                  </button>
                } @else if (p.loanId !== null) {
                  <a [routerLink]="['/loans', p.loanId]">
                    <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: p }" />
                  </a>
                } @else {
                  <span class="line">
                    <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: p }" />
                  </span>
                }
              </li>
            }
            @if (f.other.count) {
              <li>
                <span class="line">
                  <span class="tick on"><ui-icon name="check" [size]="12" /></span>
                  <span class="who">{{ 'envelopes.otherPayments' | transloco }}</span>
                  <span class="num">{{ f.other.amount | money }}</span>
                </span>
              </li>
            }
          </ul>
          @if (canWrite() && fromSpendingOnly(f)) {
            <p>
              <a routerLink="/bills/regular">{{ 'envelopes.addRegular' | transloco }}</a>
            </p>
          }
        } @else {
          <p>{{ 'envelopes.noPayments' | transloco }}</p>
        }
        <ui-details [label]="'envelopes.whatGoesHere' | transloco">
          <app-shop-kinds
            place="fixed"
            [active]="open()"
            [canWrite]="canWrite()"
            (changed)="changed.emit()"
          />
        </ui-details>
        <ui-actions>
          @if (canWrite()) {
            <button uiButton type="button" (click)="add.emit()">
              {{ 'envelopes.addPayment' | transloco }}
            </button>
          }
          <a uiButton="secondary" routerLink="/bills/regular">{{ 'envelopes.allPayments' | transloco }}</a>
        </ui-actions>
      </ui-dialog>
    }
    <ng-template #row let-p>
      <span class="tick" [class.on]="p.paid">
        @if (p.paid) {
          <ui-icon name="check" [size]="12" />
        }
        <span class="visually-hidden">{{
          p.paid ? ('envelopes.paid' | transloco) : ('envelopes.waiting' | transloco)
        }}</span></span
      >
      <span class="who"
        >{{ p.name }} <span class="meta">{{ p.date | day }}</span></span
      >
      <span class="amount num"
        >{{ p.estimated ? ('envelopes.about' | transloco) : '' }}{{ p.amount | money }}
        @if (compared(p); as text) {
          <span class="meta">{{ text }}</span>
        }
      </span>
    </ng-template>
  `,
  styles: `
    .big {
      display: block;
      font-size: var(--type-2xl);
      line-height: 1.2;
    }
    ul {
      margin: 0 -8px;
      padding: 0;
      list-style: none;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    li > button,
    li > a,
    .line {
      display: grid;
      grid-template-columns: 20px minmax(0, 1fr) auto;
      gap: 10px;
      align-items: center;
      width: 100%;
      min-height: 48px;
      padding: 6px 8px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: inherit;
      text-align: left;
      text-decoration: none;
    }
    li > button:hover,
    li > a:hover {
      background: var(--sunk);
    }
    .who {
      overflow-wrap: anywhere;
    }
    .amount {
      display: flex;
      flex-direction: column;
      text-align: right;
      white-space: nowrap;
    }
    .tick {
      display: grid;
      place-items: center;
      width: 20px;
      height: 20px;
      border: 1.5px solid var(--field);
      border-radius: var(--round);
    }
    .tick.on {
      border-color: var(--ok-soft);
      background: var(--ok-soft);
      color: var(--ok);
    }
  `,
})
export class PaymentsDialog {
  readonly open = model(false);
  readonly fixed = input<FixedView | null>(null);
  readonly canWrite = input(false);
  readonly edit = output<PaymentView>();
  readonly add = output<void>();
  /** Purchases moved: sums of the month are not what they were. */
  readonly changed = output<void>();
  protected readonly fromSpendingOnly = fromSpendingOnly;

  protected compared(p: PaymentView) {
    if (!p.saved) return '';
    const amount = money(Math.abs(p.saved));
    return p.saved > 0
      ? tr('envelopes.lessThanUsual', { amount })
      : tr('envelopes.moreThanUsual', { amount });
  }
}
