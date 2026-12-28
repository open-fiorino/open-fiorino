import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, Told } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Check,
  Details,
  Dialog,
  Facts,
  Field,
  Form,
  Icon,
  Notice,
  UiInput,
  UiNumber,
  day,
  money,
  quantity,
} from '../../ui';
import { type NearbyAnswer, nearbyValue, placeOf, placeText } from './model';

/**
 * What similar flats nearby were sold for, from the public register of prices: a hint the person may use as
 * today's value of the home. Nothing of it is saved here.
 */
@Component({
  selector: 'app-nearby-sales',
  imports: [
    Actions,
    Button,
    Check,
    Details,
    Dialog,
    Facts,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'things.nearbyHeading' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="ask()">
        <p class="meta">{{ 'things.nearbyText' | transloco }}</p>
        <ui-field
          [label]="'things.nearbyPlace' | transloco"
          [hint]="'things.nearbyPlaceHint' | transloco"
          example="52.2297, 21.0122"
        >
          <input uiInput name="place" required autocomplete="off" [(ngModel)]="place" />
        </ui-field>
        @if (canLocate) {
          <div>
            <button uiButton="secondary" type="button" [busy]="locating()" (click)="locate()">
              <ui-icon name="target" />{{ 'things.nearbyHere' | transloco }}
            </button>
          </div>
        }
        <ui-field [label]="'things.nearbyArea' | transloco" suffix="m²">
          <input
            uiInput
            uiNumber
            name="area"
            min="10"
            max="500"
            step="0.01"
            inputmode="decimal"
            required
            [(ngModel)]="area"
          />
        </ui-field>
        <ui-check [label]="'things.nearbyConsent' | transloco" [(checked)]="consent" />
        <ui-actions>
          <button uiButton="secondary" [busy]="form.busy()">{{ 'things.nearbyAsk' | transloco }}</button>
        </ui-actions>
      </form>

      @if (answer(); as a) {
        <section class="answer" aria-live="polite">
          @if (a.hint; as h) {
            <dl uiFacts>
              <dt>{{ 'things.nearbyMedian' | transloco }}</dt>
              <dd class="total">{{ 'things.perM2' | transloco: { price: whole(h.median) } }}</dd>
              <dt>{{ 'things.nearbyRange' | transloco }}</dt>
              <dd>{{ 'things.nearbyRangeValue' | transloco: { low: whole(h.low), high: whole(h.high) } }}</dd>
              <dt>{{ 'things.nearbyCount' | transloco }}</dt>
              <dd>{{ 'things.nearbyCountValue' | transloco: { count: h.count, km: a.km } }}</dd>
              <dt>{{ 'things.nearbyNewest' | transloco }}</dt>
              <dd>{{ date(h.newest) }}</dd>
              <dt>{{ 'things.nearbyFor' | transloco: { area: count(usedArea()) } }}</dt>
              <dd class="total">{{ whole(value(h.median)) }}</dd>
            </dl>
            <ui-actions>
              <button uiButton type="button" (click)="take(value(h.median))">
                {{ 'things.nearbyUse' | transloco }}
              </button>
            </ui-actions>
          } @else {
            <ui-notice kind="warning">
              {{ 'things.nearbyTooFew' | transloco: { count: a.count, km: a.km } }}
            </ui-notice>
          }
          <p class="meta">{{ 'things.nearbySource' | transloco: { day: date(a.answeredOn) } }}</p>
          <ui-details [label]="'things.nearbyLimits' | transloco">
            <p>{{ 'things.nearbyLimitsWhat' | transloco }}</p>
            <p>{{ 'things.nearbyLimitsIndex' | transloco }}</p>
            <p>{{ 'things.nearbyLimitsGaps' | transloco }}</p>
          </ui-details>
        </section>
      }
    </ui-dialog>
  `,
  styles: `
    form {
      margin-bottom: 8px;
    }
    form p {
      margin: 0;
    }
    .answer {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .answer p {
      margin: 0;
    }
  `,
})
export class NearbySales {
  private readonly api = inject(Api);
  /** The dialog is shown. */
  readonly open = model(false);
  /** The value the person chose to use, in zloty. */
  readonly use = output<number>();

  protected readonly form = new Submit();
  protected readonly place = signal('');
  protected readonly area = signal<number | null>(null);
  protected readonly consent = signal(false);
  protected readonly locating = signal(false);
  protected readonly answer = signal<NearbyAnswer | null>(null);
  protected readonly usedArea = signal(0);
  protected readonly canLocate = typeof navigator !== 'undefined' && 'geolocation' in navigator;

  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly date = day;
  protected readonly count = quantity;
  protected value = (median: number) => nearbyValue(median, this.usedArea());

  protected locate() {
    this.locating.set(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        this.place.set(placeText(p.coords.latitude, p.coords.longitude));
        this.locating.set(false);
      },
      () => {
        this.form.fail(tr('things.nearbyNoLocation'));
        this.locating.set(false);
      },
      { timeout: 15_000 },
    );
  }

  protected async ask() {
    const point = placeOf(this.place());
    if (!point) {
      this.form.fail(tr('things.nearbyPlaceWrong'), { place: tr('things.nearbyPlaceWrong') });
      return;
    }
    const area = this.area()!;
    this.answer.set(null);
    await this.form.run(async () => {
      try {
        const body = { ...point, area, consent: this.consent() };
        this.answer.set(await this.api.post<NearbyAnswer>('things/nearby-sales', body));
        this.usedArea.set(area);
      } catch (e) {
        if (e instanceof HttpErrorResponse && e.status === 502) throw new Told(tr('things.nearbyDown'));
        throw e;
      }
    });
  }

  protected take(value: number) {
    this.use.emit(value);
    this.open.set(false);
  }
}
