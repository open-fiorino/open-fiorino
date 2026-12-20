import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Auth } from '../../core/auth';
import { tr } from '../../core/i18n';
import { day, Details, MoneyPipe, percent } from '../../ui';
import { ABOUT, type Oki, type Relief, type ReliefPerson } from './relief-model';
import { TranslocoPipe } from '@jsverse/transloco';

/** What OKI is, under its account or in place of one. `bare`: without its own heading to unfold. */
@Component({
  selector: 'app-about-oki',
  imports: [TranslocoPipe, Details, MoneyPipe, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #text>
      <p>
        {{
          'tax.okiText'
            | transloco: { investments: (oki().investments | money), savings: (oki().savings | money) }
        }}
      </p>
      @if (oki().rate; as rate) {
        <p>{{ 'tax.okiTax' | transloco: { year: year(), rate: pct(rate) } }}</p>
      }
      <p>
        <a [href]="oki().url" target="_blank" rel="noopener">{{ 'tax.okiAct' | transloco }}</a>
      </p>
    </ng-template>
    @if (bare()) {
      <ng-container [ngTemplateOutlet]="text" />
    } @else {
      <ui-details [label]="'tax.whatIs' | transloco: { name: 'OKI' }">
        <ng-container [ngTemplateOutlet]="text" />
      </ui-details>
    }
  `,
})
export class AboutOki {
  readonly oki = input.required<Oki>();
  readonly year = input.required<number>();
  readonly bare = input(false);
  protected readonly pct = (x: number) => percent(x, { digits: 2 });
}

/** The kinds of accounts a person does not have, together in one line: no bars and no zeros. */
@Component({
  selector: 'app-no-accounts',
  imports: [AboutOki, Details, MoneyPipe, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (missing().length) {
      <ui-details [label]="'tax.missingAccounts' | transloco: { names: names() }" data-testid="missing">
        @for (m of missing(); track m.kind) {
          <p>
            <strong>{{ m.name }}.</strong> {{ m.text }}
            @if (m.limit) {
              {{ 'tax.limitIs' | transloco: { year: data().year, limit: (m.limit | money) } }}
            }
            @if (canWrite() && !m.from) {
              <a routerLink="/investments/accounts" [queryParams]="{ new: m.kind }">{{
                'tax.addNamed' | transloco: { name: m.name }
              }}</a>
            }
          </p>
          @if (m.kind === 'oki') {
            <app-about-oki [oki]="data().oki!" [year]="data().year" [bare]="true" />
          }
        }
      </ui-details>
    }
  `,
})
export class NoAccounts {
  readonly data = input.required<Relief>();
  readonly person = input.required<ReliefPerson>();
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly missing = computed(() => {
    const [d, p] = [this.data(), this.person()];
    const from = d.oki && d.year < Number(d.oki.start.slice(0, 4)) ? d.oki.start : '';
    return [
      ...(['ike', 'ikze'] as const)
        .filter((kind) => !p[kind]?.accounts.length)
        .map((kind) => ({
          kind,
          name: kind.toUpperCase(),
          text: ABOUT[kind],
          limit: d.limits[kind],
          from: '',
        })),
      ...(d.oki && !p.oki.length
        ? [
            {
              kind: 'oki' as const,
              name: 'OKI',
              text: from ? tr('tax.okiStarts', { start: day(from) }) : '',
              limit: 0,
              from,
            },
          ]
        : []),
    ];
  });
  protected readonly names = computed(() =>
    this.missing()
      .map((m) => m.name)
      .join(', '),
  );
}
