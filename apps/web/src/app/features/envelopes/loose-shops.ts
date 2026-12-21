import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { Button, Dialog, MoneyPipe, Notice, plural, Skeleton } from '../../ui';
import type { EnvelopeView } from './model';

interface Shop {
  key: string;
  name: string;
  amount: number;
  count: number;
  likely: number | null;
}
interface Assigned {
  rule: number;
  name: string;
  before: { id: number; categoryId: number }[];
}

/** Shops in no envelope, one at a time: a click on an envelope sends it there now and from now on. */
@Component({
  selector: 'app-loose-shops',
  imports: [Button, Dialog, MoneyPipe, Notice, Skeleton, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'envelopes.whichEnvelope' | transloco" [(open)]="open">
      @if (note(); as n) {
        <ui-notice
          [kind]="n.kind"
          [action]="last() ? ('common.undo' | transloco) : ''"
          [busy]="busy()"
          (act)="undo()"
          >{{ n.text }}</ui-notice
        >
      }
      @if (list.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      } @else if (shop(); as s) {
        <div>
          <strong class="shop">{{ s.name }}</strong>
          <span class="meta num">{{ s.amount | money }}, {{ purchases(s.count) }}</span>
        </div>
        <div class="chips" role="group" [attr.aria-label]="'envelopes.whichEnvelope' | transloco">
          @for (e of sorted(); track e.id; let first = $first) {
            <button
              type="button"
              [class.likely]="first && s.likely === e.id"
              [disabled]="busy()"
              (click)="assign(s, e)"
            >
              <span class="dot" [style.background]="'var(--env-' + e.color + ')'"></span>{{ e.name }}
            </button>
          }
        </div>
        <p class="meta">{{ 'envelopes.nextGoAlone' | transloco: { left: items().length } }}</p>
        <button uiButton="link" type="button" (click)="skip(s)">
          {{ 'envelopes.skipShop' | transloco }}
        </button>
      } @else if (list.isLoading()) {
        <ui-skeleton [lines]="3" />
      } @else {
        <p>{{ 'envelopes.allHaveEnvelope' | transloco }}</p>
        <div>
          <button uiButton type="button" (click)="open.set(false)">{{ 'common.done' | transloco }}</button>
        </div>
      }
    </ui-dialog>
  `,
  styles: `
    .shop {
      display: block;
      font-size: var(--type-xl);
      overflow-wrap: anywhere;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .chips button {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid var(--field);
      border-radius: var(--round);
      background: var(--card);
    }
    .chips button:hover {
      background: var(--sunk);
    }
    .chips .likely {
      border-color: var(--text);
      font-weight: 500;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: var(--round);
    }
    [uiButton='link'] {
      align-self: flex-start;
    }
  `,
})
export class LooseShops {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly month = input.required<string>();
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly changed = output<void>();

  protected readonly errorText = errorText;
  protected readonly purchases = (n: number) => plural(n, 'envelopes.purchaseCount');
  protected readonly list = get<{ items: Shop[] }>(() =>
    this.open() ? { url: 'envelopes/loose', query: { month: this.month() } } : undefined,
  );
  private readonly skipped = signal<string[]>([]);
  private readonly gone = signal<string[]>([]);
  protected readonly items = computed(() => {
    const away = new Set([...this.gone(), ...this.skipped()]);
    return (this.list.value()?.items ?? []).filter((s) => !away.has(s.key));
  });
  protected readonly shop = computed(() => this.items()[0]);
  protected readonly sorted = computed(() => {
    const likely = this.shop()?.likely;
    return [...this.envelopes()].sort((a, b) => Number(b.id === likely) - Number(a.id === likely));
  });
  protected readonly busy = signal(false);
  protected readonly note = signal<Note | null>(null);
  protected readonly last = signal<(Assigned & { key: string }) | null>(null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.note.set(null);
        this.last.set(null);
        this.skipped.set([]);
        this.gone.set([]);
      });
    });
  }

  protected skip(s: Shop) {
    this.skipped.update((k) => [...k, s.key]);
  }

  protected async assign(s: Shop, e: EnvelopeView) {
    this.busy.set(true);
    let done: Assigned | null = null;
    this.last.set(null);
    const ok = await attempt(this.note, async () => {
      done = await this.api.post<Assigned>('envelopes/loose', {
        month: this.month(),
        key: s.key,
        envelopeId: e.id,
      });
    });
    this.busy.set(false);
    if (!ok) return;
    this.note.set({
      kind: 'success',
      text: tr('envelopes.shopAssigned', { name: s.name, envelope: e.name }),
    });
    this.last.set({ ...(done as unknown as Assigned), key: s.key });
    this.gone.update((k) => [...k, s.key]);
    this.changed.emit();
  }

  protected async undo() {
    const last = this.last();
    if (!last) return;
    this.busy.set(true);
    const ok = await attempt(this.note, async () => {
      await this.api.delete(`bank/rules/${last.rule}`);
      if (last.before.length) await this.api.post('bank/transactions/assign', { items: last.before });
    });
    this.busy.set(false);
    this.last.set(null);
    if (!ok) return;
    this.note.set(null);
    this.gone.update((k) => k.filter((x) => x !== last.key));
    this.changed.emit();
  }
}
