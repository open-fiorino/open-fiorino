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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AgentHowTo } from '../../core/agent-how-to';
import { Failure } from '../../core/failure';
import { Api, errorText, get, getPage } from '../../core/api';
import { Submit } from '../../core/submit';
import { urlState } from '../../core/url-state';
import {
  Actions,
  Button,
  Card,
  DayPipe,
  Details,
  Dialog,
  Empty,
  Field,
  Form,
  Icon,
  Notice,
  Pagination,
  Skeleton,
  UiInput,
  Scene,
} from '../../ui';
import { AgentAccess } from '../settings/agent-access';
import { AnswerChart } from './answer-chart';
import {
  type Message,
  paragraphs,
  PROMPTS,
  route,
  sourceText,
  type Status,
  type Thread,
  type ThreadItem,
  usageText,
} from './model';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

type View = 'chat' | 'mcp';
const VIEWS = [
  { path: '/ask', label: tr('chat.chatTab') },
  { path: '/ask', label: tr('chat.connectAgent'), query: { view: 'mcp' } },
];

/** The last message right above the question field; of a long one, its beginning. */
const reveal = () => document.querySelector('.messages > :last-child')?.scrollIntoView({ block: 'nearest' });

@Component({
  selector: 'app-chat-page',
  imports: [
    AgentAccess,
    AgentHowTo,
    Scene,
    Failure,
    Header,
    HeaderAction,
    TranslocoPipe,
    Actions,
    AnswerChart,
    Button,
    Card,
    DayPipe,
    Details,
    Dialog,
    Empty,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    Pagination,
    RouterLink,
    Skeleton,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat.page.html',
  styleUrl: './chat.page.css',
})
export class ChatPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly here = inject(ActivatedRoute);
  /** `?question=…` from the app-wide search: asked at once when the chat is ready, otherwise only filled in. */
  readonly asked = input<string>(undefined, { alias: 'question' });
  protected readonly views = VIEWS;
  protected readonly prompts = PROMPTS;
  protected readonly paragraphs = paragraphs;
  protected readonly sourceText = sourceText;
  protected readonly route = route;
  protected readonly usageText = usageText;
  protected readonly errorText = errorText;
  protected readonly size = 8;

  protected readonly state = urlState({ view: 'chat', thread: '' });
  protected readonly view = computed(() => this.state().view as View);
  protected readonly threadId = computed(() => Number(this.state().thread) || null);

  protected readonly status = get<Status>(() => ({ url: 'chat' }));
  protected readonly ready = computed(() => {
    const s = this.status.value();
    return !!s?.enabled && s.consent;
  });
  protected readonly thread = get<Thread>(() => {
    const id = this.threadId();
    return id && this.ready() ? { url: `chat/threads/${id}` } : undefined;
  });
  protected readonly page = signal(1);
  protected readonly threads = getPage<ThreadItem>(() =>
    this.ready() ? { url: 'chat/threads', query: { page: this.page(), pageSize: this.size } } : undefined,
  );
  /** Kept while the next conversation loads, and extended by answers without a reload. */
  protected readonly messages = linkedSignal<Thread | undefined, Message[]>({
    source: () => this.thread.value(),
    computation: (t, before) => t?.messages ?? (this.threadId() ? (before?.value ?? []) : []),
  });

  protected readonly question = signal('');
  protected readonly pending = signal('');
  protected readonly form = new Submit();
  protected readonly consentForm = new Submit();
  protected readonly confirming = signal(false);
  protected readonly error = signal('');
  protected readonly telling = signal(false);
  protected readonly announced = signal('');

  constructor() {
    // A conversation opens at its newest answer.
    effect(() => {
      if (this.thread.value()) setTimeout(reveal);
    });
    let used = '';
    effect(() => {
      const text = this.asked()?.trim().slice(0, 500);
      const s = this.status.value();
      if (!text || !s || text === used) return;
      used = text;
      untracked(() => {
        this.question.set(text);
        void this.router.navigate([], {
          relativeTo: this.here,
          queryParams: { question: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
        if (s.enabled && s.consent) void this.ask();
      });
    });
  }

  protected setView(view: View) {
    this.state.update((s) => ({ ...s, view }));
  }

  protected open(id: number | null) {
    this.confirming.set(false);
    this.form.reset();
    this.state.update((s) => ({ ...s, view: 'chat', thread: id ? String(id) : '' }));
  }

  protected async agree() {
    if (await this.consentForm.run(() => this.api.post('chat/consent'))) this.status.reload();
  }

  protected async withdraw() {
    this.telling.set(false);
    this.error.set('');
    try {
      await this.api.delete('chat/consent');
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.status.reload();
  }

  protected pick(prompt: string) {
    this.question.set(prompt);
    void this.ask();
  }

  /** Enter sends, Shift+Enter starts a new line. */
  protected enter(e: Event) {
    if ((e as KeyboardEvent).shiftKey) return;
    e.preventDefault();
    (e.target as HTMLTextAreaElement).form?.requestSubmit();
  }

  protected async ask() {
    const question = this.question().trim();
    if (!question) return;
    this.pending.set(question);
    setTimeout(reveal);
    let answer: { threadId: number; messages: Message[] } | undefined;
    const ok = await this.form.run(async () => {
      answer = await this.api.post('chat/ask', { question, threadId: this.threadId() ?? undefined });
    });
    this.pending.set('');
    this.status.reload();
    if (!ok || !answer) return;
    this.question.set('');
    this.announced.set(tr('chat.answerIs', { paragraphs: paragraphs(answer.messages[1].text)[0] ?? '' }));
    this.messages.update((m) => [...m, ...answer!.messages]);
    if (answer.threadId !== this.threadId()) {
      this.state.update((s) => ({ ...s, thread: String(answer!.threadId) }));
      this.page.set(1);
    }
    this.threads.reload();
    setTimeout(reveal);
  }

  protected async remove(id: number) {
    this.error.set('');
    try {
      await this.api.delete(`chat/threads/${id}`);
    } catch (e) {
      this.error.set(errorText(e));
      return;
    }
    this.open(null);
    this.threads.reload();
  }
}
