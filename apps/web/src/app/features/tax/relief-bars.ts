import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { get } from '../../core/api';
import { Card, Meter, MoneyPipe } from '../../ui';
import { bar, type Limit, type Relief, status } from './relief-model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface Row {
  key: string;
  title: string;
  limit: Limit;
}

/** This year's IKE and IKZE limits in short, for the investments page; the details are on the tax page. */
@Component({
  selector: 'app-relief-bars',
  imports: [TranslocoPipe, Card, Meter, MoneyPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows().length) {
      <ui-card [heading]="'tax.limitsOf' | transloco: { year: year }">
        <a uiCardActions routerLink="/limits">{{ 'tax.taxesAndLimits' | transloco }}</a>
        <ul>
          @for (r of rows(); track r.key) {
            <li [attr.data-testid]="'bar-' + r.key">
              <div class="line">
                <span class="title">{{ r.title }}</span>
                <span class="num meta">{{
                  'tax.paidOf' | transloco: { paid: (r.limit.paid | money), limit: (r.limit.limit | money) }
                }}</span>
              </div>
              <ui-meter [parts]="parts(r.limit)" />
              <span [class.over]="r.limit.over > 0">{{ text(r.limit) }}</span>
            </li>
          }
        </ul>
      </ui-card>
    }
  `,
  styles: `
    ul {
      display: flex;
      flex-direction: column;
      gap: 16px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    li + li {
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px 12px;
    }
    .title {
      font-weight: 500;
    }
    .over {
      color: var(--err);
      font-weight: 500;
    }
  `,
})
export class ReliefBars {
  protected readonly year = new Date().getFullYear();
  private readonly data = get<Relief>(() => ({ url: `tax/relief/${this.year}` }));
  protected readonly rows = computed<Row[]>(() => {
    const d = this.data.hasValue() ? this.data.value() : undefined;
    if (!d) return [];
    const several = d.people.length > 1;
    return d.people.flatMap((p) =>
      (['ike', 'ikze'] as const).flatMap((kind) => {
        const limit = p[kind];
        if (!limit?.accounts.length) return [];
        const name = kind.toUpperCase();
        return [{ key: `${kind}-${p.id}`, title: several ? `${name} · ${p.name}` : name, limit }];
      }),
    );
  });
  protected readonly parts = (l: Limit) => bar(l);
  protected readonly text = (l: Limit) => status(l).text + (l.left > 0 ? tr('tax.untilYearEnd') : '');
}
