import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import {
  addMonths,
  Button,
  Card,
  envelopeColor,
  Icon,
  type IconName,
  inMonthNamed,
  longMonth,
  money,
  MoneyPipe,
  monthName,
  Notice,
  type Option,
  plural,
  Segmented,
  Stepper,
} from '../../ui';
import { IconMark } from './icon-mark';
import { type MonthView, poolAfter, type Starting, upToTen } from './model';

interface Row {
  key: string;
  id: number | null;
  name: string;
  icon: IconName;
  color: number | string;
  note: string;
  /** What the money to distribute already counts for it. */
  before: number;
  /** What the shortcut "average" gives; null leaves the amount. */
  usual: number | null;
  jar: boolean;
}

/** Amounts of a whole month on one screen: the first start of a home, and every month after it. */
@Component({
  selector: 'app-amounts-editor',
  imports: [Button, Card, Icon, IconMark, MoneyPipe, Notice, RouterLink, Segmented, Stepper, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (starting(); as s) {
      <div>
        <h2>{{ s.known ? ('envelopes.ready' | transloco) : ('envelopes.howMuchToSpend' | transloco) }}</h2>
        <p class="meta">
          {{ s.known ? ('envelopes.readyText' | transloco) : ('envelopes.howMuchText' | transloco) }}
        </p>
        @if (!s.known) {
          <a uiButton="secondary" routerLink="/import" [queryParams]="{ from: 'bank' }">{{
            'common.uploadStatement' | transloco
          }}</a>
        }
      </div>
    }
    <section class="pool" [attr.aria-label]="'envelopes.toDistribute' | transloco">
      <span class="meta">{{
        pool() < 0 ? ('envelopes.tooMuchGiven' | transloco) : ('envelopes.toDistribute' | transloco)
      }}</span>
      <strong class="num" [class.down]="pool() < 0" aria-live="polite">{{
        (pool() < 0 ? -pool() : pool()) | money
      }}</strong>
      <span class="meta">{{ from() }}</span>
      <span class="parts" aria-hidden="true">
        @for (p of parts(); track $index) {
          <i [style.background]="p.color" [style.flex-grow]="p.share"></i>
        }
      </span>
    </section>

    @if (!starting()) {
      <div class="chips" role="group" [attr.aria-label]="'envelopes.shortcuts' | transloco">
        @if (hasUsual()) {
          <button type="button" (click)="fill('usual')">{{ 'envelopes.fillAverage' | transloco }}</button>
        }
        <button type="button" (click)="fill('previous')">
          {{ 'envelopes.fillPrevious' | transloco: { month: inPrevious() } }}
        </button>
        <button type="button" (click)="fill('zero')">{{ 'envelopes.fillZero' | transloco }}</button>
      </div>
    }

    @if (view().fixed; as f) {
      <ui-card [heading]="'envelopes.fixed' | transloco">
        <ul>
          <li>
            <app-icon-mark icon="payments" [color]="0" />
            <span class="who">
              <strong>{{ 'envelopes.fixed' | transloco }}</strong>
              @if (f.items.length) {
                <span class="meta">{{ payments(f.items.length) }}</span>
              }
            </span>
            <button uiButton="secondary" type="button" (click)="openPayments.emit()">
              {{ f.estimated ? ('envelopes.about' | transloco) : '' }}{{ f.amount | money }}
            </button>
          </li>
        </ul>
      </ui-card>
    }
    @for (g of groups(); track g.heading) {
      <ui-card [heading]="g.heading">
        <ul>
          @for (r of g.rows; track r.key) {
            <li [class.off]="skipped().includes(r.key)">
              <app-icon-mark [icon]="r.icon" [color]="r.color" />
              <span class="who">
                <strong>{{ r.name }}</strong>
                <span class="meta">{{ r.note }}</span>
              </span>
              @if (skipped().includes(r.key)) {
                <button uiButton="secondary" type="button" (click)="bring(r)">
                  {{ 'envelopes.bringBack' | transloco }}
                </button>
              } @else {
                @if (starting() && !r.jar) {
                  <button
                    uiButton="icon"
                    type="button"
                    [attr.aria-label]="'envelopes.skip' | transloco: { name: r.name }"
                    (click)="skip(r)"
                  >
                    <ui-icon name="close" [size]="18" />
                  </button>
                }
                <ui-stepper
                  [label]="'envelopes.amountOf' | transloco: { name: r.name }"
                  [value]="amounts()[r.key] ?? null"
                  (valueChange)="set(r.key, $event)"
                />
              }
            </li>
          }
        </ul>
      </ui-card>
    }

    @if (form.message()) {
      <ui-notice kind="error">{{ form.message() }}</ui-notice>
    }
    <div class="foot">
      @if (starting()) {
        <span class="meta">{{ 'envelopes.changeAnyTime' | transloco }}</span>
        <button uiButton type="button" [busy]="form.busy()" (click)="start()">
          {{ 'envelopes.begin' | transloco }}
        </button>
      } @else {
        <ui-segmented [label]="'envelopes.forHowLong' | transloco" [options]="scopes()" [(value)]="scope" />
        <span class="row">
          <button uiButton="secondary" type="button" (click)="cancel.emit()">
            {{ 'common.cancel' | transloco }}
          </button>
          <button uiButton type="button" [busy]="form.busy()" (click)="save()">
            {{ 'common.save' | transloco }}
          </button>
        </span>
      }
    </div>
  `,
  styles: `
    .pool {
      position: sticky;
      top: var(--band);
      z-index: 3;
      display: flex;
      flex-direction: column;
      padding: 16px 20px 20px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      box-shadow: 0 6px 16px -10px rgb(6 27 49 / 0.25);
    }
    .pool strong {
      font-size: var(--type-3xl);
      line-height: 1.1;
      letter-spacing: var(--tight);
    }
    .parts {
      display: flex;
      gap: 2px;
      height: 14px;
      margin-top: 12px;
      overflow: hidden;
      border-radius: var(--radius-xs);
      background: var(--sunk);
    }
    .parts i {
      flex: 1 1 0;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .chips button {
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid var(--field);
      border-radius: var(--round);
      background: var(--card);
    }
    .chips button:hover {
      background: var(--sunk);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 10px 0;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    li.off > :not(button) {
      opacity: 0.5;
    }
    .who {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px 20px;
      padding: 16px 20px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
    }
    a[uiButton] {
      margin-top: 12px;
    }
    @media (max-width: 760px) {
      li {
        gap: 10px;
      }
      .pool {
        padding: 12px 16px 16px;
      }
      .pool strong {
        font-size: var(--type-2xl);
      }
      .foot .row {
        flex: 1;
      }
      .foot .row > * {
        flex: 1;
      }
    }
  `,
})
export class AmountsEditor {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly month = input.required<string>();
  readonly view = input.required<MonthView>();
  /** Ready envelopes of a home that starts; null in every month after that. */
  readonly starting = input<Starting | null>(null);
  /** Amounts are typed and not saved. */
  readonly dirty = model(false);
  readonly saved = output<string>();
  readonly cancel = output<void>();
  readonly openPayments = output<void>();

  protected readonly rows = computed<Row[]>(() => {
    const s = this.starting();
    const v = this.view();
    const zl = (x: number) => money(x, { digits: Number.isInteger(x) ? 0 : 2 });
    return [
      ...(s
        ? s.items.map((e) => ({
            key: e.key,
            id: null,
            name: e.name,
            icon: e.icon,
            color: e.color,
            jar: false,
            before: 0,
            note:
              (s.known ? tr('envelopes.usually', { amount: zl(e.usual) }) : e.examples.join(', ')) +
              (e.joins.length ? tr('envelopes.withJoined', { names: e.joins.join(', ') }) : ''),
            usual: e.amount,
          }))
        : v.envelopes.map((e) => ({
            key: `envelope-${e.id}`,
            id: e.id,
            name: e.name,
            icon: e.icon,
            color: e.color,
            jar: false,
            note: e.usual === null ? '' : tr('envelopes.usually', { amount: zl(e.usual) }),
            before: e.base,
            usual: e.usual === null ? null : upToTen(e.usual),
          }))),
      ...v.jars.map((j) => ({
        key: `jar-${j.id}`,
        id: j.id,
        name: j.name,
        icon: 'jar' as const,
        color: 'var(--jar)',
        jar: true,
        note: j.target === null ? tr('envelopes.noGoal') : tr('envelopes.goalOf', { amount: zl(j.target) }),
        before: j.monthly,
        usual: null,
      })),
    ];
  });
  protected readonly groups = computed(() =>
    [
      { heading: tr('envelopes.planned'), rows: this.rows().filter((r) => !r.jar) },
      { heading: tr('common.jars'), rows: this.rows().filter((r) => r.jar) },
    ].filter((g) => g.rows.length),
  );
  /** Filled once from the saved amounts; a reload of the month does not take back what was typed. */
  protected readonly amounts = linkedSignal<string, Record<string, number | null>>({
    source: () => `${this.month()} ${this.starting()?.known ?? ''} ${this.rows().length}`,
    computation: () => {
      const s = this.starting();
      return Object.fromEntries(
        this.rows().map((r) => {
          const first = s?.known ? r.usual : null;
          return [r.key, r.jar || !s ? r.before : first];
        }),
      );
    },
  });
  protected readonly skipped = signal<string[]>([]);
  protected readonly hasUsual = computed(() => this.rows().some((r) => r.usual !== null));

  protected readonly pool = computed(() =>
    poolAfter(
      this.view().money?.pool ?? 0,
      this.rows().map((r) => r.before),
      this.rows().map((r) => this.amountOf(r)),
    ),
  );
  protected readonly from = computed(() => {
    const m = this.view().money;
    if (!m) return '';
    const income = tr(m.usualIncome ? 'envelopes.ofUsualIncome' : 'envelopes.ofIncome', {
      amount: money(m.income),
    });
    return m.passed > 0
      ? tr('envelopes.andPassed', { income, amount: money(m.passed), month: this.fromPrevious() })
      : income;
  });
  protected readonly parts = computed(() => {
    const color = (c: Row['color']) => (typeof c === 'string' ? c : envelopeColor(c));
    const parts = [
      { color: envelopeColor(0), share: this.view().fixed?.amount ?? 0 },
      ...this.rows().map((r) => ({ color: color(r.color), share: this.amountOf(r) })),
      { color: 'transparent', share: Math.max(0, this.pool()) },
    ];
    return parts.filter((p) => p.share > 0);
  });

  private readonly previous = computed(() => addMonths(this.month(), -1));
  protected readonly inPrevious = computed(() => inMonthNamed(Number(this.previous().slice(5)) - 1));
  private readonly fromPrevious = computed(() => longMonth(this.previous()));
  private readonly before = get<MonthView>(() =>
    this.starting() ? undefined : { url: 'envelopes', query: { month: this.previous() } },
  );
  protected readonly payments = (n: number) => plural(n, 'envelopes.paymentCount');

  protected readonly scope = signal<'month' | 'all'>('all');
  protected readonly scopes = computed<Option<'month' | 'all'>[]>(() => [
    { value: 'month', label: tr('envelopes.onlyMonth', { month: monthName(this.month())! }) },
    { value: 'all', label: tr('envelopes.followingToo') },
  ]);

  constructor() {
    effect(() => {
      const now = this.amounts();
      const s = this.starting();
      this.dirty.set(!s && this.rows().some((r) => (now[r.key] ?? 0) !== r.before));
    });
  }

  private amountOf(r: Row): number {
    return this.skipped().includes(r.key) ? 0 : (this.amounts()[r.key] ?? 0);
  }

  protected set(key: string, amount: number | null) {
    this.amounts.update((a) => ({ ...a, [key]: amount }));
  }
  protected skip(r: Row) {
    this.skipped.update((s) => [...s, r.key]);
  }
  protected bring(r: Row) {
    this.skipped.update((s) => s.filter((k) => k !== r.key));
  }

  protected fill(how: 'usual' | 'previous' | 'zero') {
    const before = this.before.value();
    const was = new Map<string, number>([
      ...(before?.envelopes ?? []).map((e) => [`envelope-${e.id}`, e.base] as const),
      ...(before?.jars ?? []).map((j) => [`jar-${j.id}`, j.monthly] as const),
    ]);
    this.amounts.update((a) =>
      Object.fromEntries(
        this.rows().map((r) => [
          r.key,
          how === 'zero' ? 0 : how === 'usual' ? (r.usual ?? a[r.key]!) : (was.get(r.key) ?? 0),
        ]),
      ),
    );
  }

  private list(jar: boolean) {
    return this.rows()
      .filter((r) => r.jar === jar && r.id !== null)
      .map((r) => ({ id: r.id!, amount: this.amountOf(r) }));
  }

  protected async save() {
    const body = {
      month: this.month(),
      following: this.scope() === 'all',
      envelopes: this.list(false),
      jars: this.list(true),
    };
    if (!(await this.form.run(() => this.api.put('envelopes/amounts', body)))) return;
    this.dirty.set(false);
    this.saved.emit(tr('envelopes.amountsSaved', { month: longMonth(this.month()) }));
  }

  protected async start() {
    const items = this.rows()
      .filter((r) => !r.jar && !this.skipped().includes(r.key))
      .map((r) => ({ key: r.key, amount: this.amountOf(r) }));
    const ok = await this.form.run(() =>
      this.api.post('envelopes/start', { month: this.month(), items, jars: this.list(true) }),
    );
    if (ok) this.saved.emit(tr('envelopes.started', { month: longMonth(this.month()) }));
  }
}
