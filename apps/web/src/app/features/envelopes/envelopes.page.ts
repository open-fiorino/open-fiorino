import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import {
  addMonths,
  Button,
  Card,
  Details,
  Empty,
  Envelope,
  Icon,
  longMonth,
  money,
  MoneyPipe,
  MonthPicker,
  duplicatesText,
  noRateText,
  Notice,
  PageHeader,
  plural,
  Stat,
} from '../../ui';
import { BufferCover } from './buffer-cover';
import { EnvelopeDialog } from './envelope-dialog';
import { EnvelopeForm } from './envelope-form';
import { EnvelopeProposal } from './envelope-proposal';
import { IncomeSplit } from './income-split';
import {
  bufferEnvelope,
  byGroup,
  type Covered,
  type EnvelopeView,
  level,
  type MonthView,
  type Proposal,
  thisMonth,
} from './model';
import { NextMonth } from './next-month';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

@Component({
  selector: 'app-envelopes-page',
  imports: [
    BufferCover,
    Button,
    Card,
    Details,
    Empty,
    Envelope,
    EnvelopeDialog,
    EnvelopeForm,
    EnvelopeProposal,
    Icon,
    IncomeSplit,
    MoneyPipe,
    MonthPicker,
    NextMonth,
    Notice,
    PageHeader,
    RouterLink,
    Stat,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './envelopes.page.html',
  styleUrl: './envelopes.page.css',
})
export class EnvelopesPage {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  /** `?month=2026-12` from a link. */
  readonly initial = input<string>(undefined, { alias: 'month' });
  /** `?koperta=3` from a link opens that envelope once the month is loaded. */
  readonly linked = input<string>(undefined, { alias: 'koperta' });

  protected readonly month = linkedSignal(() => {
    const m = this.initial();
    return m && MONTH.test(m) ? m : thisMonth();
  });
  protected readonly view = get<MonthView>(() => ({ url: 'envelopes', query: { month: this.month() } }));
  protected readonly data = linkedSignal<MonthView | undefined, MonthView | undefined>({
    source: () => (this.view.hasValue() ? this.view.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });
  protected readonly empty = computed(() => this.data()?.envelopes.length === 0);
  protected readonly proposal = get<Proposal>(() =>
    this.empty() && this.canWrite()
      ? { url: 'envelopes/proposal', query: { month: this.month() } }
      : undefined,
  );
  protected readonly categories = get<{ id: number; name: string }[]>(() => ({ url: 'bank/categories' }));
  protected readonly groups = computed(() => byGroup(this.data()?.envelopes ?? []));
  protected readonly overNames = computed(() =>
    (this.data()?.envelopes ?? [])
      .filter((e) => e.over)
      .map((e) => e.name)
      .join(', '),
  );
  protected readonly monthLabel = computed(() => longMonth(this.month()));
  protected readonly previousLabel = computed(() => longMonth(addMonths(this.month(), -1)));
  protected readonly nextLabel = computed(() => longMonth(addMonths(this.month(), 1)));
  protected readonly bufferView = computed(() => {
    const b = this.data()?.buffer;
    return b ? bufferEnvelope(b) : null;
  });
  /** Envelopes and the Buffer, as sources and targets of "Dołóż z …". */
  protected readonly withBuffer = computed(() => {
    const b = this.bufferView();
    return [...(this.data()?.envelopes ?? []), ...(b ? [b] : [])];
  });
  protected readonly covered = signal<Covered | null>(null);
  protected readonly splitting = signal(false);
  protected readonly planning = signal(false);

  protected readonly message = signal('');
  protected readonly error = signal('');
  protected readonly selected = signal<EnvelopeView | null>(null);
  protected readonly details = signal(false);
  protected readonly editing = signal(false);
  protected readonly editTarget = signal<EnvelopeView | null>(null);
  protected readonly copying = signal(false);

  protected readonly level = level;
  protected readonly errorText = errorText;
  protected readonly noRateText = noRateText;
  protected readonly duplicatesText = duplicatesText;
  protected readonly overLabel = (n: number) => plural(n, 'koperta', 'koperty', 'kopert');
  protected readonly txLabel = (n: number) => plural(n, 'transakcja', 'transakcje', 'transakcji');

  constructor() {
    let opened = '';
    effect(() => {
      const id = this.linked();
      const found = this.data()?.envelopes.find((e) => String(e.id) === id);
      if (!id || !found || opened === id) return;
      opened = id;
      this.open(found);
    });
  }

  protected setMonth(m: string) {
    this.month.set(m);
    this.covered.set(null);
    this.message.set('');
    this.error.set('');
  }

  protected open(e: EnvelopeView) {
    this.selected.set(e);
    this.details.set(true);
  }

  protected add() {
    this.editTarget.set(null);
    this.editing.set(true);
  }

  protected edit() {
    this.editTarget.set(this.selected());
    this.details.set(false);
    this.editing.set(true);
  }

  protected refresh(message: string) {
    this.message.set(message);
    this.error.set('');
    this.view.reload();
  }

  protected async copy() {
    this.copying.set(true);
    try {
      await this.api.post('envelopes/copy', { month: this.month() });
      this.refresh(`Plan skopiowany z miesiąca ${this.previousLabel()}.`);
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.copying.set(false);
  }
}
