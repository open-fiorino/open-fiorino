import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { Button, Field, Icon, Notice, plural, UiInput } from '../../ui';
import { proposedKinds, type ShopKind } from './model';

interface Earlier {
  id: number;
  categoryId: number | null;
  by: string | null;
}

/** Kinds of shops that go to an envelope (or to the regular payments) by themselves, with adding and removing. */
@Component({
  selector: 'app-shop-kinds',
  imports: [Button, Field, Icon, Notice, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (kinds(); as all) {
      @if (here().length || canWrite()) {
        <h3>{{ 'envelopes.shopKinds' | transloco }}</h3>
      }
      @if (note(); as n) {
        <ui-notice [kind]="n.kind">
          <p>{{ n.text }}</p>
          @if (asking(); as a) {
            <p>{{ a.question }}</p>
            <div class="row">
              <button
                uiButton="secondary"
                [small]="true"
                type="button"
                [busy]="busy()"
                (click)="moveEarlier(a)"
              >
                {{ 'envelopes.moveEarlier' | transloco }}
              </button>
              <button uiButton="link" [small]="true" type="button" (click)="asking.set(null)">
                {{ 'envelopes.leaveEarlier' | transloco }}
              </button>
            </div>
          }
          @if (undoing()) {
            <button uiButton="link" [small]="true" type="button" [busy]="busy()" (click)="undo()">
              {{ 'common.undo' | transloco }}
            </button>
          }
        </ui-notice>
      }
      <ul [attr.aria-label]="'envelopes.shopKinds' | transloco">
        @for (k of here(); track k.kind) {
          <li [title]="k.examples.join(', ')">
            {{ k.name }}
            @if (canWrite()) {
              <button
                type="button"
                [attr.aria-label]="'envelopes.removeShop' | transloco: { name: k.name }"
                (click)="send(k, null)"
              >
                <ui-icon name="close" [size]="14" />
              </button>
            }
          </li>
        }
      </ul>
      @if (examples()) {
        <p class="meta">{{ 'envelopes.knownShops' | transloco: { names: examples() } }}</p>
      }
      @if (canWrite()) {
        @if (proposed().length) {
          <p class="meta">{{ 'envelopes.fitsName' | transloco }}</p>
          <div class="row">
            @for (k of proposed(); track k.kind) {
              <button class="new" type="button" [disabled]="busy()" (click)="send(k, place())">
                <ui-icon name="plus" [size]="16" />{{ k.name }}
              </button>
            }
          </div>
        }
        <ui-field [label]="'envelopes.addKind' | transloco">
          <select #pick uiInput [disabled]="busy()" (change)="chosen(pick)">
            <option value=""></option>
            @for (k of others(); track k.kind) {
              <option [value]="k.kind">{{ k.name }}{{ k.place ? ' (' + k.place + ')' : '' }}</option>
            }
          </select>
        </ui-field>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    h3 {
      font-size: var(--type-m);
    }
    p {
      margin: 0;
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    ul:empty {
      display: none;
    }
    li,
    .new {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 40px;
      padding: 0 14px;
      border: 1px solid var(--field);
      border-radius: var(--round);
      background: var(--card);
    }
    li {
      background: var(--sunk);
      border-color: var(--line);
    }
    li button {
      display: grid;
      place-items: center;
      width: 32px;
      height: 36px;
      margin-right: -12px;
      padding: 0;
      border: 0;
      border-radius: var(--round);
      background: none;
      color: var(--text-2);
    }
    li button:hover {
      color: var(--text);
    }
    .new {
      border-style: dashed;
      border-color: var(--control);
      font-weight: 500;
    }
    .new:hover {
      background: var(--sunk);
    }
    @media (pointer: coarse) {
      li,
      .new {
        min-height: 44px;
      }
      li button {
        width: 40px;
        height: 44px;
      }
    }
  `,
})
export class ShopKinds {
  private readonly api = inject(Api);
  /** The envelope, or the regular payments, which have no envelope of their own. */
  readonly place = input.required<number | 'fixed'>();
  /** Its name, also while it is being typed: kinds that fit it are proposed. */
  readonly name = input('');
  readonly active = input(false);
  readonly canWrite = input(false);
  /** Purchases moved: sums of the month are not what they were. */
  readonly changed = output<void>();

  private readonly answer = get<ShopKind[]>(() => (this.active() ? { url: 'envelopes/kinds' } : undefined));
  protected readonly kinds = latest(this.answer);
  private readonly isHere = (k: ShopKind) =>
    this.place() === 'fixed' ? k.fixed : k.envelopeId === this.place();
  protected readonly here = computed(() => (this.kinds() ?? []).filter(this.isHere));
  protected readonly others = computed(() => (this.kinds() ?? []).filter((k) => !this.isHere(k)));
  protected readonly proposed = computed(() => proposedKinds(this.name(), this.others()));
  /** A few shops of every kind that comes here. */
  protected readonly examples = computed(() =>
    this.here()
      .flatMap((k) => k.examples.slice(0, this.here().length > 2 ? 2 : 4))
      .slice(0, 6)
      .join(', '),
  );

  protected readonly busy = signal(false);
  protected readonly note = signal<Note | null>(null);
  protected readonly asking = signal<{ kind: ShopKind; question: string } | null>(null);
  protected readonly undoing = signal<{ kind: ShopKind; items: Earlier[] } | null>(null);

  constructor() {
    effect(() => {
      this.place();
      if (this.active()) untracked(() => this.say(null));
    });
  }

  protected chosen(pick: HTMLSelectElement) {
    const kind = this.others().find((k) => k.kind === pick.value);
    pick.value = '';
    if (kind) void this.send(kind, this.place());
  }

  protected async send(k: ShopKind, to: number | 'fixed' | null) {
    type Sent = { from: string | null; earlier: number };
    const sent = await this.run(() => this.api.post<Sent>('envelopes/kinds', { kind: k.kind, to }));
    if (!sent) return;
    this.say({
      kind: 'success',
      text:
        to === null
          ? tr('envelopes.kindRemoved', { name: k.name })
          : sent.from
            ? tr('envelopes.shopMoved', { name: k.name, from: sent.from })
            : tr('envelopes.shopAdded', { name: k.name }),
    });
    if (sent.earlier)
      this.asking.set({
        kind: k,
        question: tr('envelopes.earlierElsewhere', {
          count: plural(sent.earlier, 'envelopes.purchaseCount'),
        }),
      });
    this.answer.reload();
  }

  protected async moveEarlier({ kind }: { kind: ShopKind }) {
    const moved = await this.run(() =>
      this.api.post<{ before: Earlier[] }>('envelopes/kinds/earlier', { kind: kind.kind }),
    );
    if (!moved) return;
    const count = plural(moved.before.length, 'envelopes.purchaseCount');
    this.say({ kind: 'success', text: tr('envelopes.earlierMoved', { count }) });
    if (moved.before.length) this.undoing.set({ kind, items: moved.before });
    this.changed.emit();
  }

  protected async undo() {
    const { kind, items } = this.undoing()!;
    const done = await this.run(async () => {
      await this.api.post('envelopes/kinds/earlier/undo', { kind: kind.kind, items });
      return true;
    });
    if (!done) return;
    this.say({ kind: 'success', text: tr('envelopes.earlierBack') });
    this.changed.emit();
  }

  private say(note: Note | null) {
    this.asking.set(null);
    this.undoing.set(null);
    this.note.set(note);
  }

  private async run<T>(what: () => Promise<T>): Promise<T | null> {
    this.busy.set(true);
    let result: T | null = null;
    await attempt(this.note, async () => {
      result = await what();
    });
    this.busy.set(false);
    return result;
  }
}
