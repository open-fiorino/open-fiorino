import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get, getPage, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Button,
  Card,
  Empty,
  Field,
  FilterBar,
  Icon,
  Notice,
  type Option,
  Pagination,
  Pill,
  Segmented,
  Skeleton,
  UiInput,
} from '../../ui';
import { AnswerDialog } from './answer-dialog';
import { FeedbackForm } from './feedback-form';
import { ago, type Item, KIND_FILTER, KINDS, STATUSES, type Summary, voteLabel } from './model';
import { debounce } from '../../core/debounce';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';

type Tab = 'public' | 'mine' | 'private';
const EMPTY = { tab: 'public', kind: '', status: '', sort: 'votes' };
const TAB_QUERY: Record<Tab, Record<string, string>> = {
  public: { public: 'true' },
  mine: { mine: 'true' },
  private: { public: 'false' },
};

@Component({
  selector: 'app-feedback-page',
  imports: [
    Header,
    TranslocoPipe,
    AnswerDialog,
    Button,
    Card,
    Empty,
    FeedbackForm,
    Field,
    FilterBar,
    FormsModule,
    Icon,
    Notice,
    Pagination,
    Pill,
    Segmented,
    Skeleton,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './feedback.page.html',
  styleUrl: './feedback.page.css',
})
export class FeedbackPage {
  private readonly api = inject(Api);
  protected readonly errorText = errorText;
  protected readonly voteLabel = voteLabel;
  protected readonly kinds = Object.entries(KIND_FILTER);
  protected readonly statuses = Object.entries(STATUSES);
  protected readonly kindLabel = (k: string) => KINDS[k as keyof typeof KINDS] ?? k;
  protected readonly statusOf = (s: string) => STATUSES[s as keyof typeof STATUSES] ?? STATUSES.new;
  protected readonly size = 20;
  protected readonly now = new Date();
  protected readonly ago = (iso: string) => ago(iso, this.now);

  protected readonly text = signal('');
  protected readonly query = signal('');
  protected readonly state = urlState(EMPTY);
  protected readonly advanced = signal(false);
  protected readonly active = computed(() => [this.state().kind, this.state().status].filter(Boolean).length);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.state()],
    computation: () => 1,
  });
  protected readonly error = signal('');
  protected readonly answering = signal<Item | null>(null);
  protected readonly answerOpen = signal(false);

  protected readonly summary = get<Summary>(() => ({ url: 'feedback/summary' }));
  protected readonly tabs = computed<Option<Tab>[]>(() => {
    const s = this.summary.value();
    const tabs: Option<Tab>[] = [
      { value: 'public', label: tr('feedback.public'), note: String(s?.public ?? '') },
      { value: 'mine', label: tr('feedback.mine'), note: String(s?.mine ?? '') },
    ];
    if (s?.admin) tabs.push({ value: 'private', label: tr('feedback.private'), note: String(s.private) });
    return tabs;
  });
  protected readonly tab = computed(() => this.state().tab as Tab);

  protected readonly items = getPage<Item>(() => {
    const s = this.state();
    return {
      url: 'feedback',
      query: {
        ...(TAB_QUERY[s.tab as Tab] ?? TAB_QUERY.public),
        kind: s.kind,
        status: s.status,
        sort: s.sort === 'new' ? '-created' : '-votes',
        q: this.query(),
        page: this.page(),
        pageSize: this.size,
      },
    };
  });
  protected readonly rows = latest(this.items);
  protected readonly filtered = computed(() => !!this.active() || !!this.query());

  constructor() {
    debounce(this.text, this.query);
  }

  protected setTab(tab: Tab) {
    this.state.update((s) => ({ ...s, tab }));
  }
  protected set(key: 'kind' | 'status' | 'sort', value: string) {
    this.state.update((s) => ({ ...s, [key]: value }));
  }
  protected clear() {
    this.state.update((s) => ({ ...s, kind: '', status: '' }));
  }

  protected async vote(item: Item) {
    this.error.set('');
    try {
      await (item.voted
        ? this.api.delete(`feedback/${item.id}/vote`)
        : this.api.put(`feedback/${item.id}/vote`, {}));
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.items.reload();
  }

  protected answer(item: Item) {
    this.answering.set(item);
    this.answerOpen.set(true);
  }

  protected reload() {
    this.items.reload();
    this.summary.reload();
  }

  protected sent() {
    this.setTab('mine');
    this.reload();
  }
}
