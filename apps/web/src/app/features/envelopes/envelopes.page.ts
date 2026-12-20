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
import { Failure } from '../../core/failure';
import { Api, errorText, get, latest } from '../../core/api';
import { Features } from '../../core/features';
import { Auth } from '../../core/auth';
import { urlState } from '../../core/url-state';
import {
  addMonths,
  Button,
  Card,
  Details,
  duplicatesText,
  Empty,
  Envelope,
  Icon,
  isMonth,
  longMonth,
  MoneyPipe,
  MonthPicker,
  noRateText,
  Notice,
  plural,
  Stat,
  Stats,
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
} from './model';
import { NextMonth } from './next-month';
import { thisMonth } from '../../core/today';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { ScreenSettings } from '../settings/screen-settings';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

@Component({
  selector: 'app-envelopes-page',
  imports: [
    Failure,
    Header,
    HeaderAction,
    ScreenSettings,
    TranslocoPipe,
    Stats,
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
    RouterLink,
    Stat,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './envelopes.page.html',
  styleUrl: './envelopes.page.css',
})
export class EnvelopesPage {
  protected readonly features = inject(Features);
  protected readonly switching = signal(false);
  /** Another budget method is in use; plans and envelopes waited for this one. */
  protected async turnOn() {
    this.switching.set(true);
    try {
      await this.api.put('savings', { budget: 'envelopes' });
      await this.features.load();
      this.view.reload();
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.switching.set(false);
    }
  }
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  /** `?envelope=3` from a link opens that envelope once the month is loaded. */
  readonly linked = input<string>(undefined, { alias: 'envelope' });

  /** `?month=2026-12`; the back button returns to the month shown before. */
  private readonly state = urlState({ month: thisMonth() }, { push: ['month'] });
  protected readonly month = computed(() => {
    const m = this.state().month;
    return isMonth(m) ? m : thisMonth();
  });
  protected readonly view = get<MonthView>(() => ({ url: 'envelopes', query: { month: this.month() } }));
  protected readonly data = latest(this.view);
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
  /** Envelopes and the Buffer, as sources and targets of "Top up from …". */
  protected readonly withBuffer = computed(() => {
    const b = this.bufferView();
    return [...(this.data()?.envelopes ?? []), ...(b ? [b] : [])];
  });
  protected readonly covered = linkedSignal<string, Covered | null>({
    source: this.month,
    computation: () => null,
  });
  protected readonly splitting = signal(false);
  protected readonly planning = signal(false);

  protected readonly message = linkedSignal({ source: this.month, computation: () => '' });
  protected readonly error = linkedSignal({ source: this.month, computation: () => '' });
  protected readonly selected = signal<EnvelopeView | null>(null);
  protected readonly details = signal(false);
  protected readonly editing = signal(false);
  protected readonly editTarget = signal<EnvelopeView | null>(null);
  protected readonly copying = signal(false);
  /** The last "Plan na …", while its message is shown. */
  protected readonly nextUndo = linkedSignal<string, number | null>({
    source: this.month,
    computation: () => null,
  });
  protected readonly undoing = signal(false);

  protected readonly level = level;
  protected readonly errorText = errorText;
  protected readonly noRateText = noRateText;
  protected readonly duplicatesText = duplicatesText;
  protected readonly overLabel = (n: number) => plural(n, 'envelopes.envelopeCount');
  protected readonly txLabel = (n: number) => plural(n, 'common.transactionCount');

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

  /** Months with transactions; a plan may go ahead of them. */
  protected readonly months = get<string[]>(() => ({ url: 'bank/months' }));

  protected setMonth(m: string) {
    this.state.set({ month: m });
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
    this.nextUndo.set(null);
    this.message.set(message);
    this.error.set('');
    this.view.reload();
  }

  protected planned(p: { text: string; undo: number }) {
    this.refresh(p.text);
    this.nextUndo.set(p.undo);
  }

  protected async undoNext() {
    const id = this.nextUndo();
    if (!id || this.undoing()) return;
    this.undoing.set(true);
    try {
      await this.api.post('envelopes/next/undo', { id });
      this.refresh(tr('envelopes.planUndone', { nextLabel: this.nextLabel() }));
    } catch (e) {
      this.nextUndo.set(null);
      this.message.set('');
      this.error.set(errorText(e));
    }
    this.undoing.set(false);
  }

  protected async copy() {
    this.copying.set(true);
    try {
      await this.api.post('envelopes/copy', { month: this.month() });
      this.refresh(tr('envelopes.planCopied', { previousLabel: this.previousLabel() }));
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.copying.set(false);
  }
}
