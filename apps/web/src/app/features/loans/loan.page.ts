import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { urlState } from '../../core/url-state';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  BarChart,
  Button,
  Card,
  type ChartMarker,
  day,
  DayPipe,
  Details,
  Field,
  Form,
  Icon,
  Legend,
  type LegendItem,
  money,
  MoneyPipe,
  month,
  Notice,
  PageHeader,
  percent,
  Pill,
  plural,
  quantity,
  QuantityPipe,
  Segmented,
  Skeleton,
  Stat,
  Table,
  TimeChart,
  UiInput,
  Stats,
} from '../../ui';
import { AnnexCalculator } from './annex-calculator';
import { LoanEventDialog } from './event-dialog';
import {
  capitalFrom,
  type LoanDetails,
  type LoanEvent,
  PAYMENT_STATES,
  payerText,
  paymentText,
  ratePeriods,
  rateText,
  yearBars,
} from './model';
import { OverpaymentCalculator } from './overpayment-calculator';
import { ScheduleTable } from './schedule-table';

type LoanView = '' | 'harmonogram' | 'nadplaty' | 'umowa';
const VIEWS: { value: LoanView; label: string }[] = [
  { value: '', label: 'Przegląd' },
  { value: 'harmonogram', label: 'Harmonogram' },
  { value: 'nadplaty', label: 'Nadpłaty' },
  { value: 'umowa', label: 'Umowa' },
];

@Component({
  selector: 'app-loan-page',
  imports: [
    Stats,
    Actions,
    AnnexCalculator,
    BarChart,
    Button,
    Card,
    DayPipe,
    Details,
    Field,
    Form,
    FormsModule,
    Icon,
    Legend,
    LoanEventDialog,
    MoneyPipe,
    Notice,
    OverpaymentCalculator,
    PageHeader,
    Pill,
    QuantityPipe,
    RouterLink,
    ScheduleTable,
    Segmented,
    Skeleton,
    Stat,
    Table,
    TimeChart,
    UiInput,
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
          @if (d.loan.canChange) {
            <a uiButton="secondary" [routerLink]="['/kredyty', d.loan.id, 'edytuj']">Edytuj</a>
            <button uiButton type="button" (click)="adding.set(true)">
              <ui-icon name="plus" />Nadpłata lub zmiana stopy
            </button>
          }
        </ui-page-header>
        <ui-segmented
          label="Widok"
          [options]="views"
          [value]="view()"
          (valueChange)="state.set({ widok: $event })"
        />

        @switch (view()) {
          @case ('') {
            <ui-card [heading]="title()" [lead]="subtitle()" [wash]="true">
              <ui-stats>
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
              </ui-stats>

              @if (d.status.current; as c) {
                <div class="split">
                  <p>
                    <strong>{{ c.date | day }}: {{ share(c.interest, c.payment) }} raty to odsetki</strong>
                  </p>
                  <div class="bar" aria-hidden="true">
                    <i class="interest" [style.flex-grow]="c.interest"></i>
                    <i class="principal" [style.flex-grow]="c.principal"></i>
                  </div>
                  <ui-stats>
                    <ui-stat label="Odsetki"
                      ><span class="dot interest"></span>{{ c.interest | money }}</ui-stat
                    >
                    <ui-stat label="Kapitał"
                      ><span class="dot principal"></span>{{ c.principal | money }}</ui-stat
                    >
                    <ui-stat label="Rata" [note]="'oprocentowanie ' + (c.rate | qty) + '%'">{{
                      c.payment | money
                    }}</ui-stat>
                  </ui-stats>
                </div>
              }

              @if (d.installment; as p) {
                <div class="due">
                  <p>
                    <ui-pill [kind]="states[p.state].kind">{{ states[p.state].label }}</ui-pill>
                    <span>{{ paymentText(p) }}</span>
                  </p>
                  <p class="meta">
                    {{ p.payment | money }}: kapitał {{ p.principal | money }}, odsetki
                    {{ p.interest | money }}.
                    @if (p.tx; as t) {
                      Z wyciągu: {{ -t.amount | money }}, {{ t.account }}.
                    }
                    @if (p.pinned) {
                      Wskazane ręcznie.
                    }
                  </p>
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
                [forecastFrom]="d.today"
                [format]="plain"
                [height]="280"
              />
              <ui-legend [items]="legend()" />
            </ui-card>
          }
          @case ('harmonogram') {
            <ui-card heading="Odsetki i kapitał rok po roku" [lead]="crossing()">
              <ui-bar-chart
                label="Odsetki, kapitał i nadpłaty rok po roku"
                valueName="razem"
                [bars]="years()"
                [format]="plain"
                [height]="240"
              />
              <ui-legend [items]="yearLegend()" />
            </ui-card>

            <ui-card
              heading="Harmonogram rok po roku"
              lead="Wybierz rok, żeby zobaczyć raty miesiąc po miesiącu."
            >
              <app-schedule-table [rows]="d.schedule" [today]="d.today" />
              <ui-details label="Jak liczymy">
                <p>
                  Odsetki liczymy co miesiąc: saldo razy roczne oprocentowanie podzielone przez 12. Kwoty
                  zaokrąglamy do grosza, a ostatnia rata wyrównuje różnice, więc kapitał sumuje się dokładnie
                  do kwoty kredytu.
                </p>
                <p>
                  Nowe oprocentowanie działa od pierwszej raty w dniu zmiany albo po nim; ratę przeliczamy na
                  liczbę rat, która została. Nadpłata zmniejsza saldo zaraz po ostatniej racie przed jej datą.
                </p>
                <p>
                  W karencji rata to same odsetki; kapitał spłacają raty po niej. Po okresie stałej stopy i od
                  jutra przy oprocentowaniu zmiennym liczymy wskaźnik z założenia plus marżę. Saldo z banku
                  zastępuje nasze wyliczenie od dnia, z którego jest.
                </p>
                <p>Bank może liczyć odsetki od dni, więc jego raty mogą się różnić o kilka złotych.</p>
              </ui-details>
            </ui-card>
          }
          @case ('nadplaty') {
            @if (d.status.leftCount) {
              <ui-card
                heading="Kalkulator nadpłaty"
                lead="Sprawdź, ile da nadpłata, zanim ją zlecisz w banku."
              >
                <app-overpayment-calculator
                  [loanId]="d.loan.id"
                  [today]="d.today"
                  [rate]="(d.status.next ?? d.status.current)?.rate ?? d.loan.rate"
                  [forecast]="d.forecast?.rate ?? null"
                  [feePercent]="d.loan.feePercent"
                  [feeUntil]="d.loan.feeUntil"
                />
              </ui-card>
              <ui-card
                heading="Kalkulator aneksu"
                lead="Sprawdź, czy nowa stała stopa z oferty banku zwróci koszt aneksu."
              >
                <app-annex-calculator [loanId]="d.loan.id" />
              </ui-card>
            }

            <ui-card heading="Nadpłaty i zmiany oprocentowania">
              @if (d.events.length) {
                <ui-table>
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Kiedy</th>
                        <th scope="col">Co</th>
                        <th scope="col" class="right">Kwota lub stopa</th>
                        <th scope="col">Efekt</th>
                        <th scope="col"><span class="visually-hidden">Akcje</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (e of d.events; track e.id) {
                        <tr>
                          <th scope="row" class="lead">{{ e.date | day }}</th>
                          <td data-label="Co">{{ what(e) }}</td>
                          <td class="right" data-label="Kwota lub stopa">
                            {{ e.type === 'rate' ? (e.rate | qty) + '%' : (e.amount | money) }}
                          </td>
                          <td data-label="Efekt">{{ effect(e) }}</td>
                          <td class="right actions">
                            @if (d.loan.canChange) {
                              <button
                                uiButton="link"
                                [small]="true"
                                type="button"
                                [attr.aria-label]="'Usuń: ' + what(e) + ' z ' + day(e.date)"
                                (click)="removeEvent(e)"
                              >
                                <ui-icon name="trash" [size]="16" />Usuń
                              </button>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </ui-table>
              } @else {
                <p class="meta">
                  Nic jeszcze nie zmieniało kredytu.{{
                    d.loan.canChange ? ' Zapisz nadpłatę albo nowe oprocentowanie.' : ''
                  }}
                </p>
              }
            </ui-card>
          }
          @case ('umowa') {
            <ui-card heading="Umowa">
              <dl class="terms">
                <div>
                  <dt>Oprocentowanie</dt>
                  <dd>
                    {{ rateText(d.loan) }}<span class="meta">{{ rateNote() }}</span>
                  </dd>
                </div>
                <div>
                  <dt>Karencja</dt>
                  <dd>{{ d.loan.grace ? months(d.loan.grace) + ', raty tylko z odsetkami' : 'Brak' }}</dd>
                </div>
                <div>
                  <dt>Opłata za nadpłatę</dt>
                  <dd>{{ feeText() }}</dd>
                </div>
                @if (payerText(d.loan); as who) {
                  <div>
                    <dt>Kto spłaca</dt>
                    <dd>{{ who }}</dd>
                  </div>
                }
                @if (d.loan.accountName; as account) {
                  <div>
                    <dt>Konto raty</dt>
                    <dd>
                      {{ account
                      }}<span class="meta"
                        >rata pobierana {{ d.loan.dueDay ?? dayOf(d.loan.firstDue) }}. dnia miesiąca</span
                      >
                    </dd>
                  </div>
                }
                @if (d.loan.envelopeName; as envelope) {
                  <div>
                    <dt>Koperta raty</dt>
                    <dd>{{ envelope }}</dd>
                  </div>
                }
                @if (d.loan.homeValue; as home) {
                  <div>
                    <dt>Wartość mieszkania</dt>
                    <dd>
                      {{ home | money
                      }}<span class="meta">po odjęciu długu {{ plain(home - d.status.balance) }}</span>
                    </dd>
                  </div>
                }
              </dl>
              @if (d.forecast; as f) {
                <form [uiForm]="assume" (submitted)="saveForecast()" class="assume">
                  <p>
                    <strong>Założenie prognozy:</strong> od {{ f.from | day }}
                    {{ d.loan.indexName || 'wskaźnik' }} {{ d.loan.indexRate | qty }}% plus marża
                    {{ d.loan.margin | qty }}%, razem {{ f.rate | qty }}% rocznie.
                  </p>
                  @if (d.loan.canChange) {
                    <div class="row">
                      <ui-field label="Wartość wskaźnika w prognozie" suffix="%">
                        <input
                          uiInput
                          type="number"
                          name="indexRate"
                          min="-10"
                          max="100"
                          step="0.01"
                          inputmode="decimal"
                          required
                          [(ngModel)]="indexRate"
                        />
                      </ui-field>
                      <ui-actions
                        ><button uiButton="secondary" [busy]="assume.busy()">
                          Zmień prognozę
                        </button></ui-actions
                      >
                    </div>
                  }
                </form>
              }
              @if (!d.loan.homeValue && d.loan.canChange) {
                <p class="meta">
                  Wartość mieszkania możesz dopisać w
                  <a [routerLink]="['/kredyty', d.loan.id, 'edytuj']">edycji kredytu</a>. Nie doliczamy jej do
                  oszczędności.
                </p>
              } @else if (d.loan.homeValue) {
                <p class="meta">Wartość mieszkania nie wchodzi do sumy oszczędności.</p>
              }
            </ui-card>

            <ui-card
              heading="Historia oprocentowania"
              lead="Okresy z tą samą stopą, od pierwszej do ostatniej raty."
            >
              <ui-table>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Od</th>
                      <th scope="col">Do</th>
                      <th scope="col" class="right">Stopa</th>
                      <th scope="col" class="right">Rata</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of periods(); track p.from) {
                      <tr>
                        <th scope="row" class="lead">
                          {{ p.from | day }}
                          @if (p.from > d.today) {
                            <span class="sub">prognoza</span>
                          } @else if (p.to > d.today) {
                            <span class="sub">obecna stopa, dalej prognoza</span>
                          }
                        </th>
                        <td data-label="Do">{{ p.to | day }}</td>
                        <td class="right" data-label="Stopa">{{ p.rate | qty }}%</td>
                        <td class="right" data-label="Rata">
                          {{ p.min === p.max ? (p.min | money) : (p.min | money) + ' – ' + (p.max | money) }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </ui-table>
            </ui-card>

            @if (d.loan.canChange) {
              <div class="row">
                @if (confirming()) {
                  <button uiButton="danger" type="button" (click)="remove()">
                    Usuń kredyt i jego historię
                  </button>
                  <button uiButton="secondary" type="button" (click)="confirming.set(false)">Anuluj</button>
                } @else {
                  <button uiButton="link" type="button" (click)="confirming.set(true)">
                    <ui-icon name="trash" [size]="16" />Usuń kredyt
                  </button>
                }
              </div>
            }
          }
        }
        @if (d.loan.canChange) {
          <app-loan-event-dialog [loanId]="d.loan.id" [(open)]="adding" (saved)="data.reload()" />
        }
      } @else if (!data.error()) {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
    </div>
  `,
  styles: `
    .back {
      align-self: flex-start;
    }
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
      border-radius: var(--round);
      background: var(--sunk);
    }
    .bar i {
      flex-basis: 0;
    }
    .interest {
      background: color-mix(in srgb, var(--accent-2) 42%, #fff);
    }
    .principal {
      background: var(--accent);
    }
    .terms {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
      gap: 14px 22px;
      margin: 0;
    }
    .terms dt {
      color: var(--text-2);
      font-size: var(--type-m);
    }
    .terms dd {
      display: flex;
      flex-direction: column;
      margin: 0;
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    .terms dd .meta {
      font-weight: 400;
    }
    .assume {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .assume p {
      margin: 0;
    }
    .assume .row {
      align-items: flex-start;
    }
    .assume ui-field {
      flex: 1 1 200px;
      max-width: 260px;
    }
    .due {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .due p {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .due ui-pill {
      margin-right: 8px;
    }
    .dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      margin-right: 8px;
      border-radius: 3px;
    }
  `,
})
export class LoanPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  readonly id = input.required<string>();

  protected readonly views = VIEWS;
  protected readonly state = urlState<{ widok: LoanView }>({ widok: '' }, { push: ['widok'] });
  protected readonly view = computed(() => VIEWS.find((v) => v.value === this.state().widok)?.value ?? '');
  protected readonly errorText = errorText;
  protected readonly day = day;
  protected readonly rateText = rateText;
  protected readonly payerText = payerText;
  protected readonly paymentText = paymentText;
  protected readonly states = PAYMENT_STATES;
  protected readonly dayOf = (iso: string) => Number(iso.slice(8, 10));
  protected readonly months = (n: number) => plural(n, 'miesiąc', 'miesiące', 'miesięcy');
  protected readonly assume = new Submit();
  protected readonly indexRate = signal<number | null>(null);
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly adding = signal(false);
  protected readonly confirming = signal(false);
  protected readonly error = signal('');

  protected readonly data = get<LoanDetails>(() => ({ url: `loans/${this.id()}` }));
  protected readonly d = computed(() => (this.data.hasValue() ? this.data.value() : undefined));

  constructor() {
    effect(() => this.indexRate.set(this.d()?.loan.indexRate ?? null));
  }

  protected readonly rateNote = computed(() => {
    const d = this.d();
    const now = d && (d.status.next ?? d.status.current);
    return now ? `najbliższa rata: ${quantity(now.rate)}%` : '';
  });
  protected readonly feeText = computed(() => {
    const l = this.d()?.loan;
    if (!l?.feePercent) return 'Brak';
    return `${quantity(l.feePercent)}%${l.feeUntil ? ` do ${day(l.feeUntil)}` : ' przez cały kredyt'}`;
  });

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
  protected readonly legend = computed<LegendItem[]>(() => {
    const events = this.d()?.events ?? [];
    const d = this.d();
    const ahead = !!d && this.dates().some((x) => x > d.today);
    return [
      { kind: 'line', label: ahead ? 'Do spłaty, dane do dziś' : 'Do spłaty' },
      ...(ahead ? [{ kind: 'dotted' as const, label: 'Prognoza' }] : []),
      ...(this.baseline() ? [{ kind: 'dash' as const, label: 'Bez nadpłat' }] : []),
      ...(events.some((e) => e.type === 'overpayment')
        ? [{ kind: 'filled' as const, label: 'Nadpłata' }]
        : []),
      ...(events.some((e) => e.type !== 'overpayment')
        ? [{ kind: 'hollow' as const, label: 'Zmiana oprocentowania lub saldo z banku' }]
        : []),
    ];
  });
  protected readonly baseline = computed(() => this.lines().baseline);
  protected readonly years = computed(() => {
    const d = this.d();
    return d ? yearBars(d.schedule, d.today) : [];
  });
  protected readonly yearLegend = computed<LegendItem[]>(() => {
    const d = this.d();
    return [
      { kind: 'bar', label: 'Kapitał w ratach' },
      ...(d?.schedule.some((r) => r.overpayment) ? [{ kind: 'soft' as const, label: 'Nadpłaty' }] : []),
      { kind: 'muted', label: 'Odsetki' },
      ...(this.years().some((y) => y.faded) ? [{ kind: 'faded' as const, label: 'Prognoza' }] : []),
    ];
  });
  protected readonly crossing = computed(() => {
    const d = this.d();
    const r = d && capitalFrom(d.schedule);
    if (!d || !r) return 'Ile z rat i nadpłat idzie na kapitał, a ile na odsetki.';
    return r.date <= d.today
      ? `Od ${day(r.date)} w racie jest więcej kapitału niż odsetek.`
      : `Od ${day(r.date)} w racie będzie więcej kapitału niż odsetek.`;
  });
  protected readonly periods = computed(() => ratePeriods(this.d()?.schedule ?? []));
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
        e.type === 'overpayment'
          ? `Nadpłata ${money(e.amount!)}`
          : e.type === 'balance'
            ? `Saldo z banku ${money(e.amount!)}`
            : `Oprocentowanie ${quantity(e.rate!)}%`,
    })),
  );

  protected share(part: number, whole: number) {
    return whole ? percent(part / whole, { digits: 0 }) : '0%';
  }

  protected effect(e: LoanEvent) {
    const r = e.result;
    if (!r) return '–';
    const saved = `${money(r.savedInterest)} mniej odsetek`;
    if (e.effect === 'lower' && r.lowerPayment > 0) return `Rata niższa o ${money(r.lowerPayment)}, ${saved}`;
    if (r.fewerMonths > 0) return `${plural(r.fewerMonths, 'rata', 'raty', 'rat')} mniej, ${saved}`;
    return saved;
  }

  protected what(e: LoanEvent) {
    if (e.type === 'rate') return 'Zmiana oprocentowania';
    if (e.type === 'balance') return 'Saldo z banku';
    return e.effect === 'shorter' ? 'Nadpłata, krótszy okres' : 'Nadpłata, niższa rata';
  }

  protected async saveForecast() {
    const d = this.d();
    if (!d) return;
    const { id, ...loan } = d.loan;
    if (await this.assume.run(() => this.api.put(`loans/${id}`, { ...loan, indexRate: this.indexRate() }))) {
      this.data.reload();
    }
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
