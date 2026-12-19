import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Auth } from '../../core/auth';
import { Button, Card, Details, Empty, MoneyPipe, percent } from '../../ui';
import type { Oki } from './relief-model';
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

/** Stands where a limit would be when the person has no such account: no bar and no zeros. */
@Component({
  selector: 'app-no-account',
  imports: [TranslocoPipe, Button, Card, Details, Empty, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="name()" [attr.data-testid]="'no-' + kind()">
      <ui-empty
        small
        icon="chart"
        [heading]="'tax.notConfigured' | transloco: { name: name() }"
        [text]="from()"
      >
        @if (canWrite() && !from()) {
          <a uiButton="secondary" routerLink="/investments/accounts" [queryParams]="{ new: kind() }">{{
            'tax.addAccount' | transloco
          }}</a>
        }
      </ui-empty>
      <ui-details [label]="'tax.whatIs' | transloco: { name: name() }"><ng-content /></ui-details>
    </ui-card>
  `,
  styles: `
    p {
      margin: 0;
    }
  `,
})
export class NoAccount {
  readonly kind = input.required<'ike' | 'ikze' | 'oki'>();
  readonly name = input.required<string>();
  /** When it cannot be opened yet: since when it can. */
  readonly from = input('');
  protected readonly canWrite = inject(Auth).canWrite;
}
