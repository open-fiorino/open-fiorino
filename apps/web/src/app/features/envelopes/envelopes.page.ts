import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { thisMonth, today } from '../../core/today';
import { urlState } from '../../core/url-state';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';
import {
  Card,
  DayPipe,
  duplicatesText,
  Empty,
  Envelope,
  HowTo,
  Icon,
  inMonthNamed,
  isMonth,
  Jar,
  longMonth,
  money,
  MoneyPipe,
  monthName,
  MonthPicker,
  noRateText,
  Notice,
  percent,
  plural,
} from '../../ui';
import { BillForm } from '../bills/bill-form';
import { JarForm } from '../savings/jar-form';
import { ScreenSettings } from '../settings/screen-settings';
import { AmountsEditor } from './amounts-editor';
import { EnvelopeDialog, type Purchase } from './envelope-dialog';
import { EnvelopeEdit } from './envelope-edit';
import { JarDialog } from './jar-dialog';
import { JoinProposal } from './join-proposal';
import { LooseShops } from './loose-shops';
import {
  envelopeKey,
  type EnvelopeView,
  jarKey,
  type JarView,
  type MonthView,
  type PaymentView,
  places,
  POOL,
  type Starting,
} from './model';
import { MoneyDrag } from './money-drag';
import { type Moved, MoneyMove } from './money-move';
import { MovePurchase } from './move-purchase';
import { NewEnvelope } from './new-envelope';
import { OtherWords } from './other-words';
import { PaymentsDialog } from './payments-dialog';

type Window =
  'envelope' | 'edit' | 'payments' | 'payment' | 'jar' | 'jarForm' | 'move' | 'new' | 'loose' | 'purchase';

/** A month of the home in envelopes: money to distribute, tiles, regular payments and jars. */
@Component({
  selector: 'app-envelopes-page',
  imports: [
    AmountsEditor,
    BillForm,
    Card,
    DayPipe,
    Empty,
    Envelope,
    EnvelopeDialog,
    EnvelopeEdit,
    Failure,
    Header,
    HeaderAction,
    HowTo,
    Icon,
    Jar,
    JarDialog,
    JarForm,
    JoinProposal,
    LooseShops,
    MoneyDrag,
    MoneyMove,
    MoneyPipe,
    MonthPicker,
    MovePurchase,
    NewEnvelope,
    NgTemplateOutlet,
    Notice,
    OtherWords,
    PaymentsDialog,
    ScreenSettings,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './envelopes.page.html',
  styleUrl: './envelopes.page.css',
  host: { '(window:beforeunload)': 'keep($event)' },
})
export class EnvelopesPage {
  private readonly api = inject(Api);
  protected readonly features = inject(Features);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly day = today();
  /** `?envelope=3` from a link opens that envelope once the month is loaded. */
  readonly linked = input<string>(undefined, { alias: 'envelope' });

  /** `?loose=1` opens the shops in no envelope. */
  readonly loose = input<string>();

  /** `?month=2026-12&set=1`; the back button leaves the amounts, then returns to the month shown before. */
  private readonly state = urlState({ month: thisMonth(), set: '' }, { push: ['month', 'set'] });
  protected readonly month = computed(() => {
    const m = this.state().month;
    return isMonth(m) ? m : thisMonth();
  });
  protected readonly view = get<MonthView>(() => ({ url: 'envelopes', query: { month: this.month() } }));
  protected readonly data = latest(this.view);
  protected readonly months = get<string[]>(() => ({ url: 'bank/months' }));

  /** A home without envelopes gets the ready ones to accept. */
  protected readonly first = computed(() => {
    const d = this.data();
    return !!d && !d.envelopes.length && this.canWrite();
  });
  protected readonly starting = get<Starting>(() =>
    this.first() ? { url: 'envelopes/start', query: { month: this.month() } } : undefined,
  );

  // ---- amounts of the month
  protected readonly dirty = signal(false);
  protected readonly editing = signal(false);
  /** Amounts reloaded after saving may look changed for a moment; without the editor nothing is unsaved. */
  protected readonly unsaved = computed(() => this.editing() && this.dirty());

  protected readonly places = computed(() => (this.data() ? places(this.data()!) : []));
  protected readonly poolKey = POOL;
  protected readonly envelopeKey = envelopeKey;
  protected readonly jarKey = jarKey;

  // ---- messages
  protected readonly message = linkedSignal<string, Moved | null>({
    source: this.month,
    computation: () => null,
  });
  protected readonly error = linkedSignal({ source: this.month, computation: () => '' });
  protected readonly undoing = signal(false);
  protected readonly switching = signal(false);

  // ---- windows, one at a time
  private readonly window = signal<Window | null>(null);
  protected readonly isOpen = (w: Window) => this.window() === w;
  private readonly chosen = signal<number | null>(null);
  protected readonly envelope = computed(
    () => this.data()?.envelopes.find((e) => e.id === this.chosen()) ?? null,
  );
  private readonly chosenJar = signal<number | null>(null);
  protected readonly jar = computed(() => this.data()?.jars.find((j) => j.id === this.chosenJar()) ?? null);
  protected readonly payment = signal<PaymentView | null>(null);
  protected readonly purchase = signal<Purchase | null>(null);
  protected readonly ends = signal<{ from?: string; to?: string }>({});

  private readonly accountsAnswer = get<{ id: number; name: string; level: string }[]>(() =>
    this.canWrite() ? { url: 'bank/accounts' } : undefined,
  );
  protected readonly accounts = computed(() =>
    (this.accountsAnswer.value() ?? []).filter((a) => a.level === 'full'),
  );

  protected readonly errorText = errorText;
  protected readonly noRateText = noRateText;
  protected readonly duplicatesText = duplicatesText;
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly shops = (n: number) => plural(n, 'envelopes.purchaseCount');
  protected readonly monthTitle = computed(() =>
    tr('envelopes.amountsFor', { month: longMonth(this.month()) }),
  );
  protected readonly howSteps = [tr('envelopes.how1'), tr('envelopes.how2'), tr('envelopes.how3')];

  protected readonly setLabel = computed(() => {
    const d = this.data();
    return d && !d.set && this.month() > thisMonth()
      ? tr('envelopes.setMonth', { month: monthName(this.month())! })
      : tr('envelopes.distribute');
  });
  protected readonly inherited = computed(() => {
    const d = this.data();
    if (!d || d.set || this.month() <= thisMonth()) return '';
    const previous = Number(this.month().slice(5)) - 2;
    return tr('envelopes.inherited', {
      month: longMonth(this.month()),
      previous: inMonthNamed((previous + 12) % 12),
    });
  });
  protected readonly leftText = computed(() => {
    const t = this.data()!.totals;
    if (t.left < 0) return tr('envelopes.overTogether', { amount: money(-t.left) });
    const left = tr('envelopes.leftTogether', { amount: money(t.left) });
    return t.perDay && this.month() === thisMonth()
      ? tr('envelopes.andPerDay', { left, amount: this.whole(Math.floor(t.perDay)) })
      : left;
  });
  protected readonly dueText = computed(() => {
    const d = this.data()!.fixed!.due;
    if (!d.count) return tr('envelopes.allPaid');
    return tr('envelopes.stillToPay', {
      amount: (d.estimated ? tr('envelopes.about') : '') + money(d.amount),
    });
  });
  protected readonly jarsTogether = computed(() =>
    money(this.data()!.jars.reduce((s, j) => s + Math.round(j.saved * 100), 0) / 100),
  );
  protected readonly nearest = computed(() => this.data()?.fixed?.items.find((p) => !p.paid) ?? null);

  constructor() {
    // The first start and the address say whether amounts are being set; typed ones are not lost without asking.
    effect(() => {
      const want = this.state().set === '1' && this.canWrite();
      untracked(() => {
        if (!want && this.unsaved() && !this.mayLeave()) {
          this.state.update((s) => ({ ...s, set: '1' }));
          return;
        }
        if (!want) this.dirty.set(false);
        this.editing.set(want);
      });
    });
    effect(() => {
      if (this.loose() && this.data()?.unassigned.count && this.canWrite())
        untracked(() => this.window() ?? this.window.set('loose'));
    });
    let opened = '';
    effect(() => {
      const id = this.linked();
      const found = this.data()?.envelopes.find((e) => String(e.id) === id);
      if (!id || !found || opened === id) return;
      opened = id;
      untracked(() => this.show(found));
    });
  }

  /** Closing the tab asks too. A listener that gives `false` would always ask, so this one gives nothing. */
  protected keep(e: Event) {
    if (this.unsaved()) e.preventDefault();
  }
  /** Asked by the router too, before another screen opens. */
  mayLeave(): boolean {
    return !this.unsaved() || confirm(tr('envelopes.unsaved'));
  }

  protected setMonth(month: string) {
    this.state.update((s) => ({ ...s, month }));
  }
  protected setAmounts(on: boolean) {
    if (!on) this.dirty.set(false);
    this.state.update((s) => ({ ...s, set: on ? '1' : '' }));
    scrollTo({ top: 0 });
  }

  protected setOpen(w: Window, open: boolean) {
    if (open) this.window.set(w);
    else if (this.window() === w) this.window.set(null);
  }
  protected show(e: EnvelopeView) {
    this.chosen.set(e.id);
    this.window.set('envelope');
  }
  protected change(e: EnvelopeView) {
    this.chosen.set(e.id);
    this.window.set('edit');
  }
  protected showJar(j: JarView) {
    this.chosenJar.set(j.id);
    this.window.set('jar');
  }
  protected openMove(ends: { from?: string; to?: string }) {
    // Nothing to give: the target says so better than an empty form.
    const from = this.places().find((p) => p.key === ends.from);
    if (from && from.has <= 0) return;
    this.ends.set(ends);
    this.window.set('move');
  }
  protected editPayment(p: PaymentView | null) {
    this.payment.set(p);
    this.window.set('payment');
  }
  protected movePurchase(p: Purchase) {
    this.purchase.set(p);
    this.window.set('purchase');
  }

  protected refresh(text: string) {
    if (text) this.say({ text, undo: async () => undefined }, false);
    this.view.reload();
  }
  protected readonly canUndo = signal(false);
  protected say(m: Moved, undo = true) {
    this.error.set('');
    this.message.set(m);
    this.canUndo.set(undo);
    this.view.reload();
  }
  protected async undo() {
    this.undoing.set(true);
    try {
      await this.message()!.undo();
      this.message.set(null);
    } catch (e) {
      this.message.set(null);
      this.error.set(errorText(e));
    }
    this.undoing.set(false);
    this.view.reload();
  }

  protected amountsSaved(text: string) {
    this.dirty.set(false);
    this.setAmounts(false);
    this.refresh(text);
  }

  /** Another budget method is in use; amounts and envelopes waited for this one. */
  protected async turnOn() {
    this.switching.set(true);
    try {
      await this.api.put('savings', { budget: 'envelopes' });
      await this.features.load();
      this.view.reload();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.switching.set(false);
  }

  protected envelopeNote(e: EnvelopeView) {
    if (e.over) return tr('envelopes.tooMuch');
    if (e.carried)
      return tr('envelopes.withPrevious', {
        amount: money(e.carried),
      });
    return tr('envelopes.of', { amount: this.short(e.amount) });
  }
  protected readonly short = (x: number) => money(x, { digits: Number.isInteger(x) ? 0 : 2 });
  protected level(e: EnvelopeView) {
    const all = e.amount + e.carried;
    return all > 0 ? e.left / all : 0;
  }
  protected jarNote(j: JarView) {
    return j.target
      ? tr('envelopes.shareOfGoal', {
          share: percent(Math.floor(Math.min(1, j.saved / j.target) * 100) / 100, { digits: 0 }),
          amount: this.short(j.target),
        })
      : j.monthly
        ? tr('envelopes.plusMonthly', { amount: this.short(j.monthly) })
        : tr('envelopes.noGoal');
  }
}
