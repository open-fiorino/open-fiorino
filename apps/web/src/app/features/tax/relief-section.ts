import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { errorText } from '../../core/api';
import { Reminders } from '../../core/reminders';
import {
  Avatar,
  Button,
  Card,
  DayPipe,
  Details,
  Icon,
  Meter,
  type MeterPart,
  MoneyPipe,
  Notice,
  Pill,
  shortDay,
} from '../../ui';
import { LimitCard } from './limit-card';
import { inDays, PAYER_NAMES, type Payer, type Relief, remindDay, type Term } from './relief-model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Tax dates of the year and the IKE, IKZE and PPK of each person the viewer may see. */
@Component({
  selector: 'app-relief-section',
  imports: [
    TranslocoPipe,
    Avatar,
    Button,
    Card,
    DayPipe,
    Details,
    Icon,
    LimitCard,
    Meter,
    MoneyPipe,
    Notice,
    Pill,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'tax.terms' | transloco: { year: data().year }">
      <ol class="terms">
        @for (t of data().terms; track t.date) {
          <li [class.past]="t.days < 0" data-testid="term">
            <span class="when">
              <strong class="num">{{ t.date | day }}</strong>
              @if (t.days >= 0 && t.days <= 30) {
                <ui-pill kind="warn">{{ inDays(t.days) }}</ui-pill>
              } @else {
                <span class="meta num">{{ inDays(t.days) }}</span>
              }
            </span>
            <span>{{ t.text }}</span>
            @if (t.days >= 0) {
              @if (reminderOf(t.date); as r) {
                <span class="remind" data-testid="term-reminder">
                  <ui-pill kind="ok">{{ 'tax.willRemindOn' | transloco: { day: (r.day | day) } }}</ui-pill>
                  <button
                    uiButton="link"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="'tax.undoReminder' | transloco: { text: t.text }"
                    (click)="undo(r.id)"
                  >
                    {{ 'common.undo' | transloco }}
                  </button>
                </span>
              } @else {
                <span class="remind">
                  <button
                    uiButton="secondary"
                    [small]="true"
                    type="button"
                    [busy]="saving() === t.date"
                    (click)="remind(t)"
                  >
                    <ui-icon name="bell" [size]="16" />{{
                      'tax.remindOn' | transloco: { date: (remindDay(t.date, data().today) | day) }
                    }}
                  </button>
                </span>
              }
            }
          </li>
        }
      </ol>
      @if (remindError()) {
        <ui-notice kind="error">{{ remindError() }}</ui-notice>
      }
    </ui-card>

    @for (p of data().people; track p.id) {
      <section
        class="person"
        [attr.aria-label]="
          p.me
            ? ('tax.yourReliefAccounts' | transloco)
            : ('tax.reliefAccountsOf' | transloco: { name: p.name })
        "
      >
        @if (several()) {
          <h3 class="who">
            <ui-avatar [name]="p.name" [tone]="p.tone" [size]="28" />{{
              p.me ? ('tax.personYou' | transloco: { name: p.name }) : p.name
            }}
          </h3>
        }
        <div class="grid">
          @if (p.ike) {
            <app-limit-card kind="ike" [person]="p" [year]="data().year" (changed)="changed.emit()" />
          }
          @if (p.ikze) {
            <app-limit-card
              kind="ikze"
              [person]="p"
              [year]="data().year"
              [business]="data().limits.ikzeBusiness"
              [rates]="data().limits.rates"
              (changed)="changed.emit()"
            />
          }
          @for (a of p.ppk; track a.id) {
            <ui-card
              [heading]="'tax.ppkNamed' | transloco: { name: a.name }"
              [attr.data-testid]="'ppk-' + a.id"
            >
              @if (a.value !== null) {
                <p class="value">
                  <strong class="num nowrap">{{ a.value | money }}</strong>
                  <span class="meta">{{ 'tax.valueToday' | transloco }}</span>
                </p>
              }
              <table class="split">
                <thead>
                  <tr>
                    <th scope="col">{{ 'tax.whoPays' | transloco }}</th>
                    <th scope="col" class="right">{{ 'tax.inYear' | transloco: { year: data().year } }}</th>
                    <th scope="col" class="right">{{ 'common.total' | transloco }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (k of payers; track k) {
                    <tr>
                      <th scope="row">{{ payerName[k] }}</th>
                      <td class="right num">{{ a.year[k] | money }}</td>
                      <td class="right num">{{ a.total[k] | money }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              <p class="meta">{{ 'tax.ppkNote' | transloco }}</p>
              <ui-details [label]="'tax.whereSplit' | transloco">
                <p>
                  {{ 'tax.splitExplained' | transloco }}
                </p>
                <p>
                  {{
                    'tax.statePays'
                      | transloco
                        : { welcome: (data().ppk.welcome | money), annual: (data().ppk.annual | money) }
                  }}
                </p>
              </ui-details>
            </ui-card>
          }
          @if (data().oki; as o) {
            @for (a of p.oki; track a.id) {
              <ui-card
                [heading]="'tax.okiNamed' | transloco: { name: a.name }"
                [attr.data-testid]="'oki-' + a.id"
              >
                <p class="value">
                  <strong class="num nowrap">{{ a.value | money }}</strong>
                  <span class="meta">{{ 'tax.valueToday' | transloco }}</span>
                </p>
                <ui-meter [parts]="okiBar(a.value, o.investments)" />
                <p [class.over]="a.above > 0">
                  @if (a.above > 0) {
                    {{
                      'tax.aboveThreshold'
                        | transloco
                          : {
                              above: (a.above | money),
                              more: o.rate
                                ? ('tax.rateInYear' | transloco: { rate: pct(o.rate), year: data().year })
                                : '',
                            }
                    }}
                  } @else {
                    {{ 'tax.withinThreshold' | transloco: { investments: (o.investments | money) } }}
                  }
                </p>
              </ui-card>
            }
            @if (p.me && !p.oki.length) {
              <ui-card
                [heading]="
                  okiStarted()
                    ? ('tax.noOki' | transloco)
                    : ('tax.okiSince' | transloco: { start: (o.start | day) })
                "
                data-testid="oki-info"
              >
                <p>
                  {{
                    'tax.okiText'
                      | transloco: { investments: (o.investments | money), savings: (o.savings | money) }
                  }}
                </p>
                @if (o.rate) {
                  <p class="meta">{{ 'tax.okiTax' | transloco: { year: data().year, rate: pct(o.rate) } }}</p>
                }
                <a [href]="o.url" target="_blank" rel="noopener">{{ 'tax.okiAct' | transloco }}</a>
              </ui-card>
            }
          }
        </div>
      </section>
    } @empty {
      <p class="meta">{{ 'tax.noReliefAccounts' | transloco }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--gap);
    }
    .terms {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
      gap: 16px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .terms li {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 12px;
      border-top: 3px solid var(--action);
    }
    .terms li.past {
      border-top-color: var(--line);
      color: var(--text-2);
    }
    .remind {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      margin-top: 4px;
    }
    .when {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px 8px;
    }
    .person {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 8px 0 0;
      font-size: var(--type-l);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
      gap: var(--gap);
      align-items: start;
    }
    .value {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 2px 8px;
      margin: 0 0 8px;
    }
    .over {
      color: var(--err);
      font-weight: 500;
    }
    p {
      margin: 0;
    }
    .value strong {
      font-size: var(--type-xl);
    }
    .split {
      width: 100%;
      border-collapse: collapse;
    }
    .split th,
    .split td {
      padding: 8px 0;
      border-top: 1px solid var(--line);
      text-align: left;
      font-weight: 400;
    }
    .split thead th {
      border-top: 0;
      color: var(--text-2);
      font-size: var(--type-m);
      font-weight: 500;
    }
    .split .right {
      text-align: right;
    }
  `,
})
export class ReliefSection {
  readonly data = input.required<Relief>();
  readonly changed = output();
  protected readonly payers: Payer[] = ['self', 'employer', 'state'];
  protected readonly payerName = PAYER_NAMES;
  protected readonly inDays = inDays;
  protected readonly several = computed(() => this.data().people.length > 1);
  protected readonly okiStarted = computed(() => {
    const o = this.data().oki;
    return !!o && this.data().year >= Number(o.start.slice(0, 4));
  });

  private readonly reminders = inject(Reminders);
  protected readonly remindDay = remindDay;
  protected readonly saving = signal('');
  protected readonly remindError = signal('');

  constructor() {
    void this.reminders.load();
  }

  protected reminderOf(date: string) {
    return this.reminders.state()?.own.find((r) => r.source === `term:${date}`);
  }

  protected async remind(t: Term) {
    this.saving.set(t.date);
    this.remindError.set('');
    try {
      await this.reminders.create({
        title: `${t.text}: ${shortDay(t.date)}`,
        day: remindDay(t.date, this.data().today),
        source: `term:${t.date}`,
      });
    } catch (e) {
      this.remindError.set(errorText(e));
    }
    this.saving.set('');
  }

  protected async undo(id: number) {
    this.remindError.set('');
    try {
      await this.reminders.remove(id);
    } catch (e) {
      this.remindError.set(errorText(e));
    }
  }

  protected okiBar(value: number, threshold: number): MeterPart[] {
    return value > threshold ? [{ share: 1, tone: 'err' }] : [{ share: value / threshold, tone: 'dark' }];
  }

  protected pct(rate: number) {
    return `${(rate * 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`;
  }
}
