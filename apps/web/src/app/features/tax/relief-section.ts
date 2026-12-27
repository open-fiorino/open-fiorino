import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Avatar, Card, Details, Meter, type MeterPart, MoneyPipe } from '../../ui';
import { LimitCard } from './limit-card';
import { AboutOki, NoAccounts } from './no-account';
import { TermsList } from './terms-list';
import { PAYER_NAMES, type Payer, type Relief } from './relief-model';
import { TranslocoPipe } from '@jsverse/transloco';
import { locale } from '../../core/i18n';

/** Deadlines of deposits and the IKE, IKZE and PPK of each person the viewer may see. */
@Component({
  selector: 'app-relief-section',
  imports: [
    TranslocoPipe,
    AboutOki,
    NoAccounts,
    TermsList,
    Avatar,
    Card,
    Details,
    LimitCard,
    Meter,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'tax.terms' | transloco: { year: data().year }">
      <app-terms-list [terms]="terms()" />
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
          @if (p.ike?.accounts?.length) {
            <app-limit-card
              kind="ike"
              [person]="p"
              [year]="data().year"
              [sign]="p.me"
              (changed)="changed.emit()"
            />
          }
          @if (p.ikze?.accounts?.length) {
            <app-limit-card
              kind="ikze"
              [person]="p"
              [year]="data().year"
              [sign]="p.me && !p.ike?.accounts?.length"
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
                <app-about-oki [oki]="o" [year]="data().year" />
              </ui-card>
            }
          }
        </div>
        @if (p.me) {
          <app-no-accounts [data]="data()" [person]="p" />
        }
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
  protected readonly terms = computed(() => this.data().terms.filter((t) => t.about === 'limits'));
  protected readonly several = computed(() => this.data().people.length > 1);

  protected okiBar(value: number, threshold: number): MeterPart[] {
    return value > threshold ? [{ share: 1, tone: 'err' }] : [{ share: value / threshold, tone: 'dark' }];
  }

  protected pct(rate: number) {
    return `${(rate * 100).toLocaleString(locale(), { maximumFractionDigits: 2 })}%`;
  }
}
