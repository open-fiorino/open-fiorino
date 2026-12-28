import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Header } from '../../shell/header';
import {
  Actions,
  Button,
  Card,
  Dialog,
  Field,
  Form,
  Icon,
  Notice,
  Segmented,
  Skeleton,
  UiInput,
  UiNumber,
} from '../../ui';
import type { LoanSummary } from '../loans/model';
import { KINDS, type Thing, type ThingKind } from './model';
import { NearbySales } from './nearby-sales';
import { today } from '../../core/today';

interface Row {
  date: string;
  value: number | null;
}

/** Adds a home, a car or another thing of value, or changes and removes a saved one. */
@Component({
  selector: 'app-thing-form-page',
  imports: [
    Actions,
    Button,
    Card,
    Dialog,
    Failure,
    Field,
    Form,
    FormsModule,
    Header,
    Icon,
    NearbySales,
    Notice,
    RouterLink,
    Segmented,
    Skeleton,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!canWrite()) {
      <div class="stack">
        <app-header [heading]="heading()" />
        <ui-notice>{{ 'things.viewerOnly' | transloco }}</ui-notice>
        <ui-actions>
          <a uiButton="secondary" routerLink="/things">{{ 'things.back' | transloco }}</a>
        </ui-actions>
      </div>
    } @else if (saved.error()) {
      <div class="stack">
        <app-header [heading]="heading()" />
        <app-failure [of]="saved" />
      </div>
    } @else if (id() && !filled()) {
      <div class="stack">
        <app-header [heading]="heading()" />
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      </div>
    } @else {
      <form [uiForm]="form" (submitted)="save()">
        <app-header [heading]="heading()" />
        <ui-card>
          <ui-segmented [label]="'common.kind' | transloco" [options]="kinds" [(value)]="kind" />
          <div class="form-grid">
            <ui-field [label]="'common.name' | transloco" [example]="example()">
              <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
            </ui-field>
            <ui-field [label]="'things.owner' | transloco">
              <select uiInput name="owner" [(ngModel)]="owner">
                @for (p of people(); track p.id) {
                  <option [ngValue]="p.id">{{ p.name }}</option>
                }
                <option ngValue="shared">{{ 'things.shared' | transloco }}</option>
              </select>
            </ui-field>
            <ui-field [label]="'things.boughtOn' | transloco">
              <input uiInput type="date" name="boughtOn" required [(ngModel)]="boughtOn" />
            </ui-field>
            <ui-field [label]="'things.price' | transloco" [suffix]="'common.currency' | transloco">
              <input
                uiInput
                uiNumber
                name="price"
                min="0"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="price"
              />
            </ui-field>
            <ui-field [label]="'things.loan' | transloco">
              <select uiInput name="loanId" [(ngModel)]="loanId">
                <option [ngValue]="null">{{ 'things.noLoan' | transloco }}</option>
                @for (l of loans(); track l.id) {
                  <option [ngValue]="l.id">{{ l.name }}</option>
                }
              </select>
            </ui-field>
            <ui-field [label]="'things.soldOnField' | transloco">
              <input uiInput type="date" name="soldOn" [min]="boughtOn()" [(ngModel)]="soldOn" />
            </ui-field>
          </div>
        </ui-card>

        <ui-card [heading]="'things.values' | transloco">
          <div class="values" data-list>
            <p class="meta">{{ 'things.valuesText' | transloco }}</p>
            @for (r of values(); track $index) {
              <div
                class="line"
                role="group"
                [attr.aria-label]="'things.valueNumber' | transloco: { n: $index + 1 }"
              >
                <ui-field [label]="'common.date' | transloco">
                  <input
                    uiInput
                    type="date"
                    required
                    [min]="boughtOn()"
                    [name]="'valueDate' + $index"
                    [ngModel]="r.date"
                    (ngModelChange)="set($index, { date: $event })"
                  />
                </ui-field>
                <ui-field [label]="'things.value' | transloco" [suffix]="'common.currency' | transloco">
                  <input
                    uiInput
                    uiNumber
                    min="0"
                    step="0.01"
                    inputmode="decimal"
                    required
                    [name]="'valueAmount' + $index"
                    [ngModel]="r.value"
                    (ngModelChange)="set($index, { value: $event })"
                  />
                </ui-field>
                <button
                  uiButton="icon"
                  type="button"
                  [attr.aria-label]="'things.removeValue' | transloco: { n: $index + 1 }"
                  (click)="drop($index)"
                >
                  <ui-icon name="trash" />
                </button>
              </div>
            }
            <div class="more">
              <button uiButton="secondary" type="button" (click)="add()">
                <ui-icon name="plus" />{{ 'things.addValue' | transloco }}
              </button>
              @if (kind() === 'home' && nearbyOn()) {
                <button uiButton="secondary" type="button" (click)="nearby.set(true)">
                  <ui-icon name="map" />{{ 'things.nearbyOpen' | transloco }}
                </button>
              }
            </div>
          </div>
        </ui-card>

        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
          <a uiButton="secondary" routerLink="/things">{{ 'common.cancel' | transloco }}</a>
          @if (saved.value()) {
            <button uiButton="link" type="button" (click)="removing.set(true)">
              <ui-icon name="trash" [size]="16" />{{ 'common.remove' | transloco }}
            </button>
          }
        </ui-actions>
      </form>
      <app-nearby-sales [(open)]="nearby" (use)="useValue($event)" />
      @if (saved.value(); as t) {
        <ui-dialog [heading]="'things.removeQuestion' | transloco: { name: t.name }" [(open)]="removing">
          <form [uiForm]="removal" (submitted)="remove(t)">
            <p>{{ 'things.removeText' | transloco }}</p>
            <ui-actions>
              <button uiButton="danger" [busy]="removal.busy()">
                {{ 'common.confirmRemove' | transloco }}
              </button>
              <button uiButton="link" type="button" (click)="removing.set(false)">
                {{ 'common.cancel' | transloco }}
              </button>
            </ui-actions>
          </form>
        </ui-dialog>
      }
    }
  `,
  styles: `
    ui-segmented {
      margin-bottom: 16px;
    }
    .values {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .values p {
      margin: 0;
    }
    .more {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
    }
    .more > button {
      max-width: 100%;
      white-space: normal;
    }
    .line {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
      align-items: start;
      gap: 12px;
    }
    @media (max-width: 760px) {
      .line {
        grid-template-columns: minmax(0, 1fr) auto;
        padding-bottom: 12px;
        border-bottom: 1px solid var(--line);
      }
      .line ui-field:first-child {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class ThingFormPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly auth = inject(Auth);
  protected readonly canWrite = this.auth.canWrite;
  protected readonly form = new Submit();
  protected readonly removal = new Submit();
  /** Set when changing a saved thing. */
  readonly id = input<string>();
  /** A loan to join a new home to, from the loan's own screen. */
  readonly loan = input<string>();

  protected readonly kinds = KINDS;
  protected readonly kind = signal<ThingKind>('home');
  protected readonly name = signal('');
  protected readonly owner = signal<number | 'shared'>('shared');
  protected readonly boughtOn = signal('');
  protected readonly price = signal<number | null>(null);
  protected readonly loanId = signal<number | null>(null);
  protected readonly soldOn = signal('');
  protected readonly values = signal<Row[]>([]);
  protected readonly filled = signal(false);
  protected readonly removing = signal(false);
  protected readonly nearby = signal(false);

  protected readonly heading = computed(() => (this.id() ? tr('things.edit') : tr('things.add')));
  protected readonly example = computed(() =>
    this.kind() === 'home'
      ? tr('things.exampleHome')
      : this.kind() === 'car'
        ? tr('things.exampleCar')
        : tr('things.exampleOther'),
  );

  protected readonly saved = get<Thing>(() =>
    this.id() && this.canWrite() ? { url: `things/${this.id()}` } : undefined,
  );
  private readonly household = get<{ people: { id: number; name: string; disabled: boolean }[] }>(() =>
    this.canWrite() ? { url: 'household' } : undefined,
  );
  protected readonly people = computed(() =>
    (this.household.value()?.people ?? []).filter((p) => !p.disabled),
  );
  private readonly loanList = get<LoanSummary[]>(() => (this.canWrite() ? { url: 'loans' } : undefined));
  protected readonly loans = computed(() => (this.loanList.value() ?? []).filter((l) => l.level === 'full'));

  private readonly register = get<{ on: boolean }>(() =>
    this.canWrite() ? { url: 'things/nearby-sales' } : undefined,
  );
  protected readonly nearbyOn = computed(() => this.register.value()?.on ?? false);

  constructor() {
    effect(() => {
      if (this.filled() || this.id()) return;
      const me = this.auth.user()?.id;
      if (me) this.owner.set(me);
      const loan = Number(this.loan());
      if (loan > 0) this.loanId.set(loan);
      this.filled.set(true);
    });
    effect(() => {
      if (this.filled() || !this.id()) return;
      const t = this.saved.value();
      if (!t?.full) return;
      this.kind.set(t.kind);
      this.name.set(t.name);
      this.owner.set(t.full.owner ?? 'shared');
      this.boughtOn.set(t.full.boughtOn);
      this.price.set(t.full.price);
      this.loanId.set(t.full.loanId);
      this.soldOn.set(t.soldOn ?? '');
      this.values.set(t.full.values.map((v) => ({ ...v })));
      this.filled.set(true);
    });
  }

  protected set(i: number, change: Partial<Row>) {
    this.values.update((list) => list.map((r, k) => (k === i ? { ...r, ...change } : r)));
  }
  protected add() {
    this.values.update((list) => [...list, { date: '', value: null }]);
  }
  protected drop(i: number) {
    this.values.update((list) => list.filter((_, k) => k !== i));
  }

  /** Today's value from the hint of the register: a row of today, kept until the person saves. */
  protected useValue(value: number) {
    const day = today();
    this.values.update((list) =>
      list.some((r) => r.date === day)
        ? list.map((r) => (r.date === day ? { ...r, value } : r))
        : [...list, { date: day, value }],
    );
  }

  protected async save() {
    const id = this.id();
    const body = {
      kind: this.kind(),
      name: this.name(),
      boughtOn: this.boughtOn(),
      price: this.price(),
      owner: this.owner(),
      loanId: this.loanId(),
      soldOn: this.soldOn() || null,
      values: this.values(),
    };
    const ok = await this.form.run(() =>
      id ? this.api.put(`things/${id}`, body) : this.api.post<{ id: number }>('things', body),
    );
    if (ok) await this.router.navigate(['/things']);
  }

  protected async remove(t: Thing) {
    if (!(await this.removal.run(() => this.api.delete(`things/${t.id}`)))) return;
    this.removing.set(false);
    await this.router.navigate(['/things']);
  }
}
