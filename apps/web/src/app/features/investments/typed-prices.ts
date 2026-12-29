import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { today } from '../../core/today';
import { Actions, Button, DayPipe, Field, Form, MoneyPipe, QuotePipe, UiInput, UiNumber } from '../../ui';

interface Typed {
  currency: string;
  items: { date: string; price: number }[];
}

/** Prices the home types in for one share: a form, and the ones typed so far to correct or remove. */
@Component({
  selector: 'app-typed-prices',
  imports: [
    Actions,
    Button,
    DayPipe,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    TranslocoPipe,
    UiInput,
    UiNumber,
    QuotePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [uiForm]="form" (submitted)="save()">
      <p class="meta">{{ 'investments.typedLead' | transloco }}</p>
      <div class="form-grid">
        <ui-field [label]="'investments.typedDay' | transloco"
          ><input uiInput type="date" name="date" required [max]="today" [(ngModel)]="date"
        /></ui-field>
        <ui-field [label]="'investments.pricePerShare' | transloco" [suffix]="typed.value()?.currency ?? ''"
          ><input
            uiInput
            uiNumber
            name="price"
            inputmode="decimal"
            min="0.000001"
            step="any"
            required
            [(ngModel)]="price"
        /></ui-field>
      </div>
      @if (items().length) {
        <ul class="rows">
          @for (t of items(); track t.date) {
            <li>
              <span
                ><strong>{{ t.price | quote: typed.value()!.currency }}</strong>
                <span class="meta">{{ t.date | day }}</span></span
              >
              <button
                uiButton="secondary"
                [small]="true"
                type="button"
                [attr.aria-label]="'investments.typedChange' | transloco: { day: (t.date | day) }"
                (click)="edit(t)"
              >
                {{ 'common.change' | transloco }}
              </button>
              <button
                uiButton="danger"
                [small]="true"
                type="button"
                [attr.aria-label]="'investments.typedRemove' | transloco: { day: (t.date | day) }"
                (click)="remove(t.date)"
              >
                {{ 'common.remove' | transloco }}
              </button>
            </li>
          }
        </ul>
      }
      <ui-actions
        ><button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button></ui-actions
      >
    </form>
  `,
  styles: `
    ul {
      max-height: 220px;
      margin: 0;
      padding: 0;
      overflow-y: auto;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 0;
      border-bottom: 1px solid var(--line);
    }
    li:last-child {
      border-bottom: 0;
    }
    li > span {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
  `,
})
export class TypedPrices {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly instrument = input.required<number>();
  readonly saved = output();
  protected readonly today = today();
  protected readonly date = signal(today());
  protected readonly price = signal<number | null>(null);
  private readonly url = computed(() => `investments/instruments/${this.instrument()}/prices`);
  protected readonly typed = get<Typed>(() => ({ url: this.url() }));
  protected readonly items = computed(() => (this.typed.hasValue() ? this.typed.value()!.items : []));

  constructor() {
    effect(() => {
      this.instrument();
      this.form.reset();
      this.date.set(today());
      this.price.set(null);
    });
  }

  protected edit(t: Typed['items'][number]) {
    this.form.reset();
    this.date.set(t.date);
    this.price.set(t.price);
  }

  protected async save() {
    const body = { date: this.date(), price: this.price() };
    if (await this.form.run(() => this.api.put(this.url(), body))) this.done();
  }

  protected async remove(date: string) {
    if (await this.form.run(() => this.api.delete(`${this.url()}/${date}`))) this.done();
  }

  private done() {
    this.price.set(null);
    this.typed.reload();
    this.saved.emit();
  }
}
