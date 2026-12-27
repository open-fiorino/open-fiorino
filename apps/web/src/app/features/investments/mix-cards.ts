import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Auth } from '../../core/auth';
import {
  Button,
  Card,
  type CompareRow,
  CompareBars,
  Details,
  Donut,
  money,
  percent,
  ShareButton,
} from '../../ui';
import { Sign } from '../badges/sign';
import { ShareMix } from './share-mix';
import { PlanDialog, NoteDialog } from './mix-dialogs';
import { CLASS_ICONS, CLASS_NAMES, type Mix, REGION_NAMES } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const CURRENCY_NAMES: Record<string, string> = {
  PLN: tr('investments.zlotyGenitive'),
  USD: tr('investments.dollarsIn'),
  EUR: tr('investments.eurosIn'),
  GBP: tr('investments.poundsIn'),
  CHF: tr('investments.francsIn'),
};
const CURRENCY_ONE: Record<string, string> = {
  USD: tr('investments.dollar'),
  EUR: tr('investments.euro'),
  GBP: tr('investments.pound'),
  CHF: tr('investments.franc'),
};

const share = (x: number) => percent(x);
const points = (x: number) => percent(x / 100, { sign: true }).replace('%', ' pp');

/** Classes against the plan, then currencies and regions on one scale. */
@Component({
  selector: 'app-mix-cards',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    CompareBars,
    Details,
    Donut,
    NoteDialog,
    PlanDialog,
    ShareButton,
    ShareMix,
    Sign,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-card [heading]="'investments.mixTitle' | transloco" [lead]="classLead()">
      @if (canWrite()) {
        <button uiCardActions uiButton="secondary" [small]="true" type="button" (click)="planning.set(true)">
          {{ mix().plan ? ('investments.changePlan' | transloco) : ('investments.makePlan' | transloco) }}
        </button>
      }
      <ui-share-button
        uiCardActions
        [label]="'investments.shareMix' | transloco"
        (pressed)="sharing.set(true)"
      />
      <div class="parts">
        <ui-donut [slices]="slices()">
          <strong>{{ total() }}</strong>
          <span class="meta">{{ 'investments.totalInline' | transloco }}</span>
        </ui-donut>
        <ui-compare-bars
          [label]="'investments.mixTitle' | transloco"
          [previousName]="'investments.planInline' | transloco"
          [rows]="classes()"
          [format]="share"
        />
      </div>
      @if (unknownCash().length) {
        <p class="meta">
          {{ 'investments.unknownCash' | transloco: { names: unknownCash().join(', ') } }}
        </p>
      }
      <ui-details [label]="'investments.howToRead' | transloco">
        <p>
          {{ 'investments.shareExplained' | transloco }}
        </p>
        <p>
          {{ 'investments.planExplained' | transloco }}
        </p>
      </ui-details>
      <app-sign of="spreadRisk" />
    </ui-card>

    <ui-card [heading]="'investments.currenciesAndRegions' | transloco" [lead]="currencyLead()">
      @if (canWrite()) {
        <button uiCardActions uiButton="secondary" [small]="true" type="button" (click)="noting.set(true)">
          {{ 'investments.classesAndRegions' | transloco }}
        </button>
      }
      <div class="two">
        <section>
          <h3>{{ 'investments.currencies' | transloco }}</h3>
          <ui-compare-bars
            [label]="'investments.currencies' | transloco"
            [rows]="currencies()"
            [format]="share"
            [max]="max()"
          />
        </section>
        <section>
          <h3>{{ 'investments.regions' | transloco }}</h3>
          <ui-compare-bars
            [label]="'investments.regions' | transloco"
            [rows]="regions()"
            [format]="share"
            [max]="max()"
          />
        </section>
      </div>
      <ui-details [label]="'investments.howToRead' | transloco">
        @if (unknownRegion().length) {
          <p>
            {{
              'investments.unknownRegion'
                | transloco
                  : {
                      names: unknownRegion().join(', '),
                      hint: canWrite() ? ('investments.unknownRegionHint' | transloco) : '.',
                    }
            }}
          </p>
        }
        <p>{{ 'investments.regionsExplained' | transloco }}</p>
      </ui-details>
    </ui-card>

    <app-share-mix [(open)]="sharing" />
    @if (canWrite()) {
      <app-plan-dialog [current]="mix().plan" [(open)]="planning" (saved)="changed.emit()" />
      <app-note-dialog [mix]="mix()" [(open)]="noting" (saved)="changed.emit()" />
    }
  `,
  styles: `
    .parts {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 24px 40px;
    }
    .parts ui-compare-bars {
      flex: 1 1 280px;
    }
    .parts strong {
      font-size: var(--type-xl);
      letter-spacing: var(--tight);
    }
    .two {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 24px 32px;
    }
    h3 {
      margin: 0 0 12px;
      font-size: var(--type-base);
    }
  `,
})
export class MixCards {
  readonly mix = input.required<Mix>();
  readonly changed = output();
  protected readonly planning = signal(false);
  protected readonly noting = signal(false);
  protected readonly sharing = signal(false);
  protected readonly share = share;
  protected readonly canWrite = inject(Auth).canWrite;

  protected readonly classes = computed<CompareRow[]>(() =>
    this.mix().classes.map((c) => ({
      name: CLASS_NAMES[c.key],
      icon: CLASS_ICONS[c.key],
      value: c.share,
      previous: c.target === null ? null : c.target / 100,
      note: c.deviation === null ? undefined : points(c.deviation),
    })),
  );
  protected readonly slices = computed(() =>
    this.mix().classes.map((c) => ({ name: CLASS_NAMES[c.key], share: c.share })),
  );
  protected readonly total = computed(() =>
    money(this.mix().total, { digits: 0, currency: this.mix().currency }),
  );
  protected readonly classLead = computed(() => {
    const m = this.mix();
    const total = money(m.total, { digits: 0, currency: m.currency });
    if (!m.plan)
      return this.canWrite()
        ? tr('investments.totalMakePlan', { total })
        : tr('investments.totalOnly', { total });
    const worst = [...m.classes].sort((a, b) => Math.abs(b.deviation ?? 0) - Math.abs(a.deviation ?? 0))[0];
    return worst && Math.abs(worst.deviation ?? 0) >= 0.1
      ? tr('investments.farthestFromPlan', {
          total,
          toLowerCase: CLASS_NAMES[worst.key].toLowerCase(),
          deviation: points(worst.deviation!),
        })
      : tr('investments.onPlan', { total });
  });
  protected readonly currencies = computed<CompareRow[]>(() =>
    this.mix().currencies.map((c) => ({ name: c.key, value: c.share, previous: null })),
  );
  protected readonly regions = computed<CompareRow[]>(() =>
    this.mix().regions.map((r) => ({ name: REGION_NAMES[r.key], value: r.share, previous: null })),
  );
  protected readonly max = computed(() => {
    const m = this.mix();
    const top = Math.max(0.01, ...m.currencies.map((c) => c.share), ...m.regions.map((r) => r.share));
    return Math.min(1, Math.ceil(top * 10) / 10);
  });
  protected readonly currencyLead = computed(() => {
    const m = this.mix();
    const foreign = m.currencies.find((c) => c.key !== 'PLN');
    if (!foreign) return tr('investments.wholeInZloty');
    const name = CURRENCY_NAMES[foreign.key] ?? foreign.key;
    const one = CURRENCY_ONE[foreign.key] ?? tr('investments.rateOf', { currency: foreign.key });
    return tr('investments.foreignShare', {
      share: share(foreign.share),
      name,
      unit: one,
      change: money(foreign.value / 100, { digits: 0, currency: m.currency }),
    });
  });
  protected readonly unknownCash = computed(() =>
    this.mix()
      .cash.filter((c) => c.amount === null)
      .map((c) => c.name),
  );
  protected readonly unknownRegion = computed(() =>
    this.mix()
      .instruments.filter((i) => i.region === null)
      .map((i) => i.symbol),
  );
}
