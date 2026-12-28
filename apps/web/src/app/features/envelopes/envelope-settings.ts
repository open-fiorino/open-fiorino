import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { thisMonth } from '../../core/today';
import { Button, Card, Empty, Icon, money, Notice, Skeleton } from '../../ui';
import { BillForm } from '../bills/bill-form';
import type { Rule } from '../transactions/model';
import { EnvelopeDialog } from './envelope-dialog';
import { EnvelopeEdit } from './envelope-edit';
import { IconMark } from './icon-mark';
import type { EnvelopeView, MonthView } from './model';
import { NewEnvelope } from './new-envelope';
import { OtherWords, otherWords } from './other-words';

type Window = 'envelope' | 'edit' | 'new' | 'payment' | 'words';

/** "Koperty i sklepy" of the settings of Saving: what each envelope gets a month, its rest and its shops. */
@Component({
  selector: 'app-envelope-settings',
  imports: [
    BillForm,
    Button,
    Card,
    Empty,
    EnvelopeDialog,
    EnvelopeEdit,
    Failure,
    Icon,
    IconMark,
    NewEnvelope,
    Notice,
    OtherWords,
    Skeleton,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'envelopes.andShops' | transloco" data-testid="envelope-settings">
      @if (canWrite()) {
        <button uiButton="secondary" [small]="true" type="button" uiCardActions (click)="show('new')">
          <ui-icon name="plus" />{{ 'envelopes.new' | transloco }}
        </button>
      }
      @if (message()) {
        <ui-notice kind="success">{{ message() }}</ui-notice>
      }
      @if (view.error()) {
        <app-failure [of]="view" />
      } @else if (data(); as d) {
        @if (d.envelopes.length) {
          <div class="row head" aria-hidden="true">
            <span></span>
            <span>{{ 'envelopes.envelope' | transloco }}</span>
            <span class="r">{{ 'envelopes.perMonth' | transloco }}</span>
            <span class="x">{{ 'envelopes.rest' | transloco }}</span>
            <span class="r x">{{ 'envelopes.shops' | transloco }}</span>
            <span></span>
          </div>
          <ul>
            @for (e of d.envelopes; track e.id) {
              <li>
                <button type="button" class="row" (click)="open(e)">
                  <app-icon-mark [icon]="e.icon" [color]="e.color" />
                  <span class="n">{{ e.name }}</span>
                  <span class="r num">{{ whole(e.base) }}</span>
                  <span class="x">{{
                    e.keep ? ('envelopes.staysInEnvelope' | transloco) : ('envelopes.goesBack' | transloco)
                  }}</span>
                  <span class="r x num">{{ shops.value()?.[e.id] ?? 0 }}</span>
                  <ui-icon name="right" [size]="18" />
                </button>
              </li>
            }
          </ul>
        } @else {
          <ui-empty small scene="envelopes" [heading]="'envelopes.noneYet' | transloco" />
        }
        <button type="button" class="row words" (click)="show('words')">
          <span class="n">{{ 'envelopes.otherWords' | transloco }}</span>
          <span class="r num">{{ words().length }}</span>
          <ui-icon name="right" [size]="18" />
        </button>
      } @else {
        <ui-skeleton [lines]="5" />
      }
    </ui-card>

    <app-envelope-dialog
      [open]="isOpen('envelope')"
      (openChange)="setOpen('envelope', $event)"
      [envelope]="envelope()"
      [month]="month"
      [canWrite]="canWrite()"
      [moving]="false"
      (saved)="refresh($event)"
      (edit)="show('edit')"
    />
    <app-envelope-edit
      [open]="isOpen('edit')"
      (openChange)="setOpen('edit', $event)"
      [envelope]="envelope()"
      [canWrite]="canWrite()"
      (saved)="refresh($event)"
      (changed)="reload()"
    />
    <app-other-words
      [open]="isOpen('words')"
      (openChange)="setOpen('words', $event)"
      [words]="words()"
      [canWrite]="canWrite()"
      (changed)="rules.reload()"
    />
    @if (canWrite()) {
      <app-new-envelope
        [open]="isOpen('new')"
        (openChange)="setOpen('new', $event)"
        [month]="month"
        (saved)="refresh($event)"
        (payment)="show('payment')"
      />
      <app-bill-form
        [open]="isOpen('payment')"
        (openChange)="setOpen('payment', $event)"
        [accounts]="accounts()"
        [month]="month"
        (saved)="refresh($event)"
      />
    }
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .row {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr) 150px 170px 90px 18px;
      gap: 0 16px;
      align-items: center;
      width: 100%;
      min-height: 56px;
      margin-bottom: calc(var(--at-end) * -16px);
      padding: 6px 0;
      border: 0;
      border-top: 1px solid var(--line);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
    }
    button.row {
      cursor: pointer;
    }
    button.row:hover .n {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .head {
      min-height: 34px;
      border-top: 0;
      color: var(--text-2);
      font-size: var(--type-s);
    }
    .n {
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    .r {
      text-align: right;
      white-space: nowrap;
    }
    .x:not(.r) {
      padding-left: 20px;
    }
    .row ui-icon {
      color: var(--text-2);
    }
    .words {
      grid-template-columns: minmax(0, 1fr) auto 18px;
    }
    @media (max-width: 760px) {
      .row {
        grid-template-columns: 40px minmax(0, 1fr) auto 18px;
        gap: 0 12px;
        min-height: 60px;
      }
      .head,
      .x {
        display: none;
      }
      .words {
        grid-template-columns: minmax(0, 1fr) auto 18px;
      }
    }
  `,
})
export class EnvelopeSettings {
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly month = thisMonth();
  protected readonly view = get<MonthView>(() => ({ url: 'envelopes', query: { month: this.month } }));
  protected readonly data = latest(this.view);
  protected readonly shops = get<Record<number, number>>(() => ({ url: 'envelopes/shops' }));
  protected readonly rules = get<Rule[]>(() => ({ url: 'bank/rules' }));
  protected readonly words = computed(() =>
    otherWords(this.rules.value() ?? [], this.data()?.envelopes ?? []),
  );
  private readonly accountsAnswer = get<{ id: number; name: string; level: string }[]>(() =>
    this.canWrite() ? { url: 'bank/accounts' } : undefined,
  );
  protected readonly accounts = computed(() =>
    (this.accountsAnswer.value() ?? []).filter((a) => a.level === 'full'),
  );
  protected readonly message = signal('');
  protected readonly whole = (x: number) => money(x, { digits: Number.isInteger(x) ? 0 : 2 });

  private readonly window = signal<Window | null>(null);
  protected readonly isOpen = (w: Window) => this.window() === w;
  private readonly chosen = signal<number | null>(null);
  protected readonly envelope = computed(
    () => this.data()?.envelopes.find((e) => e.id === this.chosen()) ?? null,
  );

  protected open(e: EnvelopeView) {
    this.chosen.set(e.id);
    this.window.set('envelope');
  }
  protected show(w: Window) {
    this.window.set(w);
  }
  protected setOpen(w: Window, open: boolean) {
    if (open) this.window.set(w);
    else if (this.window() === w) this.window.set(null);
  }
  protected refresh(text: string) {
    if (text) this.message.set(text);
    this.reload();
  }
  protected reload() {
    this.view.reload();
    this.shops.reload();
    this.rules.reload();
  }
}
