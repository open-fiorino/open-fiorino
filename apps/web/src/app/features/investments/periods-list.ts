import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Button, money, plural, shortDay } from '../../ui';
import { lasting, type Period } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** The story of the chart in words: when the result was above zero, when below, and what was bought then. */
@Component({
  selector: 'app-periods-list',
  imports: [TranslocoPipe, Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="strip" aria-hidden="true">
      @for (r of rows(); track r.from) {
        <i [class.up]="r.sign > 0" [style.flex-grow]="r.days"></i>
      }
    </div>
    <ol>
      @for (r of newest(); track r.from) {
        <li>
          <span class="sign" [class.up]="r.sign > 0">{{ r.sign > 0 ? '+' : '−' }}</span>
          <div>
            <strong>{{ r.title }}</strong>
            <span class="meta">{{ r.dates }}</span>
          </div>
          <div class="facts">
            <span>{{ r.peak }}</span>
            @if (r.moves) {
              <span class="meta">{{ r.moves }}</span>
            }
          </div>
          <button
            uiButton="link"
            [small]="true"
            type="button"
            [attr.aria-label]="'investments.showOnChart' | transloco: { dates: r.dates }"
            (click)="show.emit(r.period)"
          >
            {{ 'investments.show' | transloco }}
          </button>
        </li>
      }
    </ol>
  `,
  styles: `
    .strip {
      display: flex;
      gap: 2px;
      height: 10px;
    }
    .strip i {
      flex: 1 1 0;
      min-width: 2px;
      border-radius: 3px;
      background: var(--err);
    }
    .strip i.up {
      background: var(--ok);
    }
    ol {
      max-height: 420px;
      margin: 12px 0 0;
      padding: 0;
      overflow-y: auto;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: 32px minmax(0, 1fr) minmax(0, 1fr) auto;
      align-items: center;
      gap: 4px 14px;
      padding: 12px 0;
      border-bottom: 1px solid var(--line);
    }
    li:last-child {
      border-bottom: 0;
    }
    li div {
      display: flex;
      flex-direction: column;
    }
    .sign {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: var(--radius-s);
      background: var(--err-soft);
      color: var(--err);
      font-size: var(--type-xl);
      font-weight: 500;
    }
    .sign.up {
      background: var(--ok-soft);
      color: var(--ok);
    }
    @media (max-width: 760px) {
      li {
        grid-template-columns: 32px minmax(0, 1fr) auto;
      }
      .facts {
        grid-row: 2;
        grid-column: 2 / -1;
      }
    }
  `,
})
export class PeriodsList {
  readonly periods = input.required<Period[]>();
  readonly currency = input('PLN');
  readonly show = output<Period>();

  protected readonly rows = computed(() => {
    const currency = this.currency();
    return this.periods().map((p, i, all) => {
      const now = i === all.length - 1;
      const moves = [
        p.buys
          ? tr('investments.buysFor', {
              count: plural(p.buys, 'investments.buyCount'),
              buysAmount: money(p.buysAmount, { digits: 0, currency }),
            })
          : '',
        p.sells ? plural(p.sells, 'investments.sellCount') : '',
      ].filter(Boolean);
      return {
        period: p,
        from: p.from,
        sign: p.sign,
        days: (Date.parse(p.to) - Date.parse(p.from)) / 86_400_000 + 1,
        title: tr('investments.streak', {
          word: p.sign > 0 ? tr('investments.inPlus') : tr('investments.inMinus'),
          from: lasting(p.from, p.to),
        }),
        dates: `${shortDay(p.from)} – ${now ? tr('investments.todayInline') : shortDay(p.to)}`,
        peak: `${p.sign > 0 ? tr('investments.mostInline') : tr('investments.leastInline')} ${money(p.peak, { digits: 0, sign: true, currency })}, ${shortDay(p.peakDate)}`,
        moves: moves.join(', '),
      };
    });
  });
  protected readonly newest = computed(() => [...this.rows()].reverse());
}
