import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  output,
  signal,
} from '@angular/core';
import { errorText } from '../../core/api';
import { Features } from '../../core/features';
import { Actions, Button, Card, Check, Icon, Notice } from '../../ui';
import { arrange, CARDS, type CardDef, cardLabel, move, type Placed, toLayout } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/**
 * "Dostosuj": which cards the dashboard shows and in what order. Up and down buttons work from the
 * keyboard and by touch; each move is read out. Saved for the person, so it follows them to other devices.
 */
@Component({
  selector: 'app-dashboard-arrange',
  imports: [TranslocoPipe, Actions, Button, Card, Check, Icon, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      [heading]="'dashboard.customize' | transloco"
      [lead]="'dashboard.customizeText' | transloco"
      data-testid="arrange"
    >
      <ol class="cards rows" [attr.aria-label]="'dashboard.cards' | transloco">
        @for (p of placed(); track p.card.id; let i = $index; let last = $last) {
          <li>
            <ui-check [label]="p.card.label" [checked]="p.shown" (checkedChange)="show(p.card, $event)" />
            <span class="moves">
              <button
                uiButton="icon"
                type="button"
                [attr.aria-label]="'dashboard.moveUp' | transloco: { label: p.card.label }"
                [attr.aria-disabled]="i === 0"
                (click)="shift(p.card, -1, $event)"
              >
                <ui-icon name="up" />
              </button>
              <button
                uiButton="icon"
                type="button"
                [attr.aria-label]="'dashboard.moveDown' | transloco: { label: p.card.label }"
                [attr.aria-disabled]="last"
                (click)="shift(p.card, 1, $event)"
              >
                <ui-icon name="chevron" />
              </button>
            </span>
          </li>
        }
      </ol>
      <p class="visually-hidden" aria-live="polite">{{ said() }}</p>
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      <ui-actions>
        <button uiButton type="button" (click)="done.emit()">{{ 'common.done' | transloco }}</button>
        <button uiButton="secondary" class="wraps" type="button" (click)="reset()">
          {{ 'dashboard.restoreDefault' | transloco }}
        </button>
      </ui-actions>
    </ui-card>
  `,
  styles: `
    .cards {
      display: flex;
      flex-direction: column;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-top: 1px solid var(--line);
    }
    li:first-child {
      border-top: 0;
    }
    ui-check {
      flex: 1;
      min-width: 0;
    }
    .moves {
      display: flex;
      flex: none;
      gap: 4px;
    }
    [aria-disabled='true'] {
      opacity: 0.35;
      cursor: default;
    }
  `,
})
export class DashboardArrange {
  private readonly features = inject(Features);
  private readonly injector = inject(Injector);
  readonly done = output();
  private readonly all = computed(() => arrange(CARDS, this.features.layout()?.dashboard ?? null));
  private readonly available = (c: CardDef) => this.features.on(c.feature);
  protected readonly placed = computed(() =>
    this.all()
      .filter((p) => this.available(p.card))
      .map((p) => ({ ...p, card: { ...p.card, label: cardLabel(p.card, this.features.budgeting()) } })),
  );
  protected readonly said = signal('');
  protected readonly error = signal('');

  protected show(card: CardDef, shown: boolean) {
    const next = this.all().map((p) => (p.card.id === card.id ? { ...p, shown } : p));
    this.said.set(tr(shown ? 'dashboard.cardShown' : 'dashboard.cardHidden', { label: card.label }));
    return this.save(next);
  }

  /** Keeps focus on the pressed button, which moves with its card. */
  protected async shift(card: CardDef, by: -1 | 1, click: Event) {
    const button = click.currentTarget as HTMLElement;
    const before = this.placed().findIndex((p) => p.card.id === card.id);
    const target = before + by;
    if (target < 0 || target >= this.placed().length) return;
    const next = move(this.all(), card.id, by, this.available);
    this.said.set(
      tr('dashboard.cardMoved', { label: card.label, target: target + 1, length: this.placed().length }),
    );
    afterNextRender(() => button.focus(), { injector: this.injector });
    await this.save(next);
  }

  protected async reset() {
    this.error.set('');
    try {
      await this.features.arrange(null);
      this.said.set(tr('dashboard.restored'));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  private async save(next: Placed[]) {
    this.error.set('');
    try {
      await this.features.arrange(toLayout(next));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
