import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import {
  Button,
  Card,
  type ChartMarker,
  day,
  DayPipe,
  Details,
  Icon,
  money,
  month,
  MoneyPipe,
  Notice,
  PageHeader,
  percent,
  plural,
  QuantityPipe,
  quantity,
  Stat,
  Table,
  TimeChart,
} from '../../ui';
import { LoanEventDialog } from './event-dialog';
import type { LoanDetails, LoanEvent } from './model';
import { OverpaymentCalculator } from './overpayment-calculator';
import { ScheduleTable } from './schedule-table';

@Component({
  selector: 'app-loan-page',
  imports: [
    Button,
    Card,
    DayPipe,
    Details,
    Icon,
    LoanEventDialog,
    MoneyPipe,
    Notice,
    OverpaymentCalculator,
    PageHeader,
    QuantityPipe,
    RouterLink,
    ScheduleTable,
    Stat,
    Table,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <a uiButton="link" routerLink="/kredyty" class="back"><ui-icon name="left" />Kredyty</a>
      @if (data.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      @if (d(); as d) {
        <ui-page-header [heading]="d.loan.name" [lead]="lead()">
          <button uiButton type="button" (click)="adding.set(true)">
            <ui-icon name="plus" />Nadpłata lub zmiana stopy
          </button>
        </ui-page-header>

        <ui-card [heading]="title()" [lead]="subtitle()">
          <div class="stats">
            <ui-stat label="Do spłaty" [note]="'z pożyczonych ' + plain(d.loan.amount)">{{
              d.status.balance | money
            }}</ui-stat>
            <ui-stat label="Raty" [note]="'zostało ' + left()"
              >{{ d.status.paidCount }} z {{ d.schedule.length }}</ui-stat
            >
            @if (d.status.last; as last) {
              <ui-stat label="Ostatnia rata" [note]="(last.payment | money) + ', rata ' + last.n">{{
                last.date | day
              }}</ui-stat>
            }
            <ui-stat label="Odsetki do końca" note="jeśli nic się nie zmieni">{{
              d.status.interestLeft | money
            }}</ui-stat>
          </div>

          @if (d.status.current; as c) {
            <div class="split">
              <p>
                <strong>{{ c.date | day }}: {{ share(c.interest, c.payment) }} raty to odsetki</strong>
              </p>
              <div class="bar" aria-hidden="true">
                <i class="interest" [style.flex-grow]="c.interest"></i>
                <i class="principal" [style.flex-grow]="c.principal"></i>
              </div>
              <div class="stats">
                <ui-stat label="Odsetki"><span class="dot interest"></span>{{ c.interest | money }}</ui-stat>
                <ui-stat label="Kapitał"
                  ><span class="dot principal"></span>{{ c.principal | money }}</ui-stat
                >
                <ui-stat label="Rata" [note]="'oprocentowanie ' + (c.rate | qty) + '%'">{{
                  c.payment | money
                }}</ui-stat>
              </div>
            </div>
          }

          <div class="paid">
            <ui-stat label="Spłacony kapitał" [note]="paidNote()">{{
              d.status.paidPrincipal | money
            }}</ui-stat>
            <ui-stat label="Zapłacone odsetki">{{ d.status.paidInterest | money }}</ui-stat>
          </div>
        </ui-card>

        <ui-card heading="Saldo kredytu" [lead]="chartLead()">
          <ui-time-chart
            label="Saldo kredytu miesiąc po miesiącu"
            name="do spłaty"
            [neutral]="true"
            [dates]="dates()"
            [values]="balance()"
            [reference]="baseline()"
            referenceName="bez nadpłat"
            [markers]="markers()"
            [format]="plain"
            [height]="280"
          />
          <div class="legend">
            <span><i class="line"></i>Do spłaty</span>
            @if (baseline()) {
              <span><i class="line dash"></i>Bez nadpłat</span>
            }
            <span><i class="mark"></i>Nadpłata</span>
            <span><i class="mark hollow"></i>Zmiana oprocentowania</span>
          </div>
        </ui-card>

        <ui-card heading="Nadpłaty i zmiany oprocentowania">
          @if (d.events.length) {
            <ui-table>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Kiedy</th>
                    <th scope="col">Co</th>
                    <th scope="col" class="right">Kwota lub stopa</th>
                    <th scope="col"><span class="visually-hidden">Akcje</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of d.events; track e.id) {
                    <tr>
                      <th scope="row" class="lead">{{ e.date | day }}</th>
                      <td data-label="Co">{{ what(e) }}</td>
                      <td class="right" data-label="Kwota lub stopa">
                        {{ e.type === 'overpayment' ? (e.amount | money) : (e.rate | qty) + '%' }}
                      </td>
                      <td class="right actions">
                        <button
                          uiButton="link"
                          [small]="true"
                          type="button"
                          [attr.aria-label]="'Usuń: ' + what(e) + ' z ' + day(e.date)"
                          (click)="removeEvent(e)"
                        >
                          <ui-icon name="trash" [size]="16" />Usuń
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
          } @else {
            <p class="meta">Nic jeszcze nie zmieniało kredytu. Zapisz nadpłatę albo nowe oprocentowanie.</p>
          }
        </ui-card>

        @if (d.status.leftCount) {
          <ui-card heading="Kalkulator nadpłaty" lead="Sprawdź, ile da nadpłata, zanim ją zlecisz w banku.">
            <app-overpayment-calculator [loanId]="d.loan.id" />
          </ui-card>
        }

        <ui-card
          heading="Harmonogram rok po roku"
          lead="Wybierz rok, żeby zobaczyć raty miesiąc po miesiącu."
        >
          <app-schedule-table [rows]="d.schedule" [today]="d.today" />
          <ui-details label="Jak liczymy">
            <p>
              Odsetki liczymy co miesiąc: saldo razy roczne oprocentowanie podzielone przez 12. Kwoty
              zaokrąglamy do grosza, a ostatnia rata wyrównuje różnice, więc kapitał sumuje się dokładnie do
              kwoty kredytu.
            </p>
            <p>
              Nowe oprocentowanie działa od pierwszej raty w dniu zmiany albo po nim; ratę przeliczamy na
              liczbę rat, która została. Nadpłata zmniejsza saldo zaraz po ostatniej racie przed jej datą.
            </p>
            <p>Bank może liczyć odsetki od dni, więc jego raty mogą się różnić o kilka złotych.</p>
          </ui-details>
        </ui-card>

        <div class="row">
          @if (confirming()) {
            <button uiButton="danger" type="button" (click)="remove()">Usuń kredyt i jego historię</button>
            <button uiButton="secondary" type="button" (click)="confirming.set(false)">Anuluj</button>
          } @else {
            <button uiButton="link" type="button" (click)="confirming.set(true)">
              <ui-icon name="trash" [size]="16" />Usuń kredyt
            </button>
          }
        </div>

        <app-loan-event-dialog [loanId]="d.loan.id" [(open)]="adding" (saved)="data.reload()" />
      } @else if (!data.error()) {
        <ui-card><div class="loading" aria-busy="true"></div></ui-card>
      }
    </div>
  `,
  styles: `
    .back {
      align-self: flex-start;
    }
    .stats,
    .paid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px 22px;
    }
    .split,
    .paid {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .paid {
      display: grid;
    }
    .bar {
      display: flex;
      height: 12px;
      overflow: hidden;
      border-radius: 99px;
      background: var(--sunk);
    }
    .bar i {
      flex-basis: 0;
    }
    .interest {
      background: var(--context);
    }
    .principal {
      background: var(--action);
    }
    .dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      margin-right: 8px;
      border-radius: 3px;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 20px;
      color: var(--text-2);
      font-size: 0.875rem;
    }
    .legend span {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .legend .line {
      width: 18px;
      height: 0;
      border-top: 2px solid var(--text);
    }
    .legend .dash {
      border-top: 2px dashed var(--text-2);
    }
    .legend .mark {
      width: 11px;
      height: 11px;
      border: 2px solid var(--action);
      border-radius: 99px;
      background: var(--action);
    }
    .legend .hollow {
      background: var(--card);
    }
    .loading {
      min-height: 320px;
    }
  `,
})
export class LoanPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  readonly id = input.required<string>();

  protected readonly errorText = errorText;
  protected readonly day = day;
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly adding = signal(false);
  protected readonly confirming = signal(false);
  protected readonly error = signal('');

  protected readonly data = get<LoanDetails>(() => ({ url: `loans/${this.id()}` }));
  protected readonly d = computed(() => (this.data.hasValue() ? this.data.value() : undefined));

  protected readonly lead = computed(() => {
    const d = this.d();
    if (!d) return '';
    const kind = d.loan.kind === 'equal' ? 'raty równe' : 'raty malejące';
    return [d.loan.bank, `${money(d.loan.amount)}, ${kind}, ${d.loan.months} rat`]
      .filter(Boolean)
      .join(' · ');
  });
  protected readonly left = computed(() => plural(this.d()?.status.leftCount ?? 0, 'rata', 'raty', 'rat'));
  protected readonly title = computed(() => {
    const d = this.d();
    if (!d) return '';
    return d.status.leftCount ? `Dziś do spłaty ${money(d.status.balance)}` : 'Kredyt spłacony';
  });
  protected readonly subtitle = computed(() => {
    const d = this.d();
    const end = d?.status.last?.date;
    if (!d || !end) return '';
    const paid = percent(1 - d.status.balance / d.loan.amount, { digits: 0 });
    return d.status.leftCount ? `Spłacono ${paid}, koniec ${month(end)}` : `Ostatnia rata ${day(end)}`;
  });
  protected readonly paidNote = computed(() => {
    const o = this.d()?.status.paidOverpayments ?? 0;
    return o ? `w tym nadpłaty ${money(o)}` : 'w ratach';
  });

  /** Both lines share one time axis, as long as the longer of the two. */
  private readonly lines = computed(() => {
    const d = this.d();
    if (!d) return { dates: [], balance: [], baseline: null };
    const w = d.withoutOverpayments;
    const dates = w && w.dates.length > d.schedule.length ? w.dates : d.schedule.map((r) => r.date);
    return {
      dates: [d.loan.firstDue, ...dates],
      balance: [d.loan.amount, ...dates.map((_, i) => d.schedule[i]?.balance ?? 0)],
      baseline: w ? [d.loan.amount, ...dates.map((_, i) => w.balance[i] ?? 0)] : null,
    };
  });
  protected readonly dates = computed(() => this.lines().dates);
  protected readonly balance = computed(() => this.lines().balance);
  protected readonly baseline = computed(() => this.lines().baseline);
  protected readonly chartLead = computed(() => {
    const d = this.d();
    const w = d?.withoutOverpayments;
    if (!d || !w) return 'Ile zostaje do spłaty po każdej racie.';
    const fewer = w.totals.count - d.totals.count;
    const saved = w.totals.interest - d.totals.interest;
    return `Nadpłaty skracają kredyt o ${plural(fewer, 'ratę', 'raty', 'rat')} i obniżają odsetki o ${money(saved)}.`;
  });
  protected readonly markers = computed<ChartMarker[]>(() =>
    (this.d()?.events ?? []).map((e) => ({
      date: e.date,
      kind: e.type === 'overpayment' ? 'buy' : 'sell',
      text:
        e.type === 'overpayment' ? `Nadpłata ${money(e.amount!)}` : `Oprocentowanie ${quantity(e.rate!)}%`,
    })),
  );

  protected share(part: number, whole: number) {
    return whole ? percent(part / whole, { digits: 0 }) : '0%';
  }

  protected what(e: LoanEvent) {
    if (e.type === 'rate') return 'Zmiana oprocentowania';
    return e.effect === 'shorter' ? 'Nadpłata, krótszy okres' : 'Nadpłata, niższa rata';
  }

  protected async removeEvent(e: LoanEvent) {
    this.error.set('');
    try {
      await this.api.delete(`loans/${this.id()}/events/${e.id}`);
      this.data.reload();
    } catch (x) {
      this.error.set(errorText(x));
    }
  }

  protected async remove() {
    this.error.set('');
    try {
      await this.api.delete(`loans/${this.id()}`);
      await this.router.navigate(['/kredyty']);
    } catch (x) {
      this.error.set(errorText(x));
    }
  }
}
