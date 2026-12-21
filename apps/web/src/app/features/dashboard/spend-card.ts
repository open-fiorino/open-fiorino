import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Auth } from '../../core/auth';
import { tr } from '../../core/i18n';
import {
  Button,
  Card,
  duplicatesText,
  Empty,
  Envelope,
  noRateText,
  PaceChart,
  Pill,
  shortMonth,
} from '../../ui';
import { type Dashboard, daysOf, dayText, headline, type Tile, tilesOf, whole, wholeLeft } from './model';

/** What is left to spend this month, or what was spent when the home has no envelopes: one number, a chart, envelopes. */
@Component({
  selector: 'app-spend-card',
  imports: [Button, Card, Empty, Envelope, PaceChart, Pill, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let b = data().budget;
    @let h = head();
    <ui-card data-pillar="saving" data-testid="budget">
      @if (!b.envelopes.length && !b.days.at(-1) && !b.previous) {
        <ui-empty
          small
          scene="envelopes"
          [heading]="
            canWrite() ? ('dashboard.createEnvelopes' | transloco) : ('dashboard.noEnvelopes' | transloco)
          "
          [text]="'dashboard.noEnvelopesText' | transloco"
        >
          @if (canWrite()) {
            <a uiButton="secondary" routerLink="/envelopes">{{ 'dashboard.goToEnvelopes' | transloco }}</a>
          }
        </ui-empty>
      } @else {
        <div>
          <div class="top">
            <h2>{{ h.heading }}</h2>
            @if (h.pill; as p) {
              <ui-pill [kind]="p.kind">{{ p.label }}</ui-pill>
            }
          </div>
          <p class="big num" [class.down]="h.bad">{{ h.amount }}</p>
          <p class="say num">{{ h.say }}</p>
        </div>
        <ui-pace-chart
          [label]="
            b.envelopes.length ? ('dashboard.chartPace' | transloco) : ('dashboard.chartBefore' | transloco)
          "
          [values]="b.days"
          [days]="days()"
          [plan]="b.envelopes.length ? b.amount : null"
          [planLabel]="'dashboard.everydayPlan' | transloco: { amount: whole(b.amount) }"
          [compare]="b.previous"
          [evenLabel]="b.envelopes.length ? ('dashboard.evenPace' | transloco) : before()"
          [month]="shortMonth(b.month)"
          [over]="h.bad"
          [hint]="
            b.envelopes.length ? ('dashboard.fixedApart' | transloco) : ('dashboard.fixedLeftOut' | transloco)
          "
          [say]="say"
        />
        @if (b.noRate) {
          <p class="meta">{{ noRateText(b.noRate) }}</p>
        }
        @if (b.duplicates) {
          <p class="meta">{{ duplicatesText(b.duplicates) }}</p>
        }
        @if (b.envelopes.length) {
          <ul
            [class.four]="b.envelopes.length > 5 || b.envelopes.length < 5"
            [attr.aria-label]="'dashboard.envelopesList' | transloco"
          >
            @for (e of tiles().shown; track e.id) {
              <li>
                <a routerLink="/envelopes" [queryParams]="{ envelope: e.id }">
                  <ui-envelope
                    [small]="true"
                    [name]="e.name"
                    [icon]="e.icon"
                    [color]="e.color"
                    [value]="wholeLeft(e.left)"
                    [note]="e.over ? ('dashboard.tooMuch' | transloco) : ('dashboard.leftIn' | transloco)"
                    [level]="level(e)"
                    [over]="e.over"
                  />
                </a>
              </li>
            }
            @if (tiles().more) {
              <li>
                <a routerLink="/envelopes">
                  <ui-envelope
                    [small]="true"
                    icon="envelope"
                    [name]="'common.all' | transloco"
                    [value]="'+' + tiles().more"
                    note=""
                    [loose]="true"
                  />
                </a>
              </li>
            }
          </ul>
        }
      }
    </ui-card>
  `,
  styles: `
    ui-card {
      gap: 14px;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .big {
      margin-top: 4px;
      font-size: var(--type-3xl);
      font-weight: 500;
      line-height: 1.05;
      letter-spacing: var(--tight-display);
    }
    .say {
      margin-top: 4px;
    }
    ul {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    ul.four {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    a:not([uiButton]) {
      display: block;
      height: 100%;
      border-radius: var(--radius);
      color: inherit;
      text-decoration: none;
    }
    @media (min-width: 961px) {
      ul {
        gap: 10px;
      }
    }
  `,
})
export class SpendCard {
  readonly data = input.required<Dashboard>();
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly head = computed(() => headline(this.data(), this.canWrite()));
  protected readonly tiles = computed(() => tilesOf(this.data().budget.envelopes));
  protected readonly days = computed(() => daysOf(this.data().budget.month));
  protected readonly before = computed(
    () => tr('ui.monthsLong').split(' ')[(Number(this.data().budget.month.slice(5)) + 10) % 12]!,
  );
  protected readonly say = (i: number) => dayText(this.data(), i);
  protected readonly level = (e: Tile) => (e.amount > 0 ? e.left / e.amount : 0);
  protected readonly whole = whole;
  protected readonly wholeLeft = wholeLeft;
  protected readonly shortMonth = shortMonth;
  protected readonly noRateText = noRateText;
  protected readonly duplicatesText = duplicatesText;
}
