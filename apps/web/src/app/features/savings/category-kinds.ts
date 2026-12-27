import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { today } from '../../core/today';
import { Card, Notice, type Option, Segmented, Skeleton } from '../../ui';
import type { CategoryKind, Kind, SplitMonth } from './model';

/** "Kategorie" of the settings of Saving with 50/30/20: each one counts as a need or a want. */
@Component({
  selector: 'app-category-kinds',
  imports: [Card, Failure, Notice, Segmented, Skeleton, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'savings.categories' | transloco" data-testid="category-kinds">
      @if (note(); as n) {
        <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
      }
      @if (view.error()) {
        <app-failure [of]="view" />
      } @else if (data()) {
        <ul>
          @for (c of categories(); track c.id) {
            <li>
              <span class="n">{{ c.name }}</span>
              @if (canWrite()) {
                <ui-segmented
                  [label]="'savings.categoryNamed' | transloco: { name: c.name }"
                  [options]="kinds"
                  [value]="c.kind"
                  (valueChange)="setKind(c, $event)"
                />
              } @else {
                <span class="meta">{{
                  c.kind === 'need' ? ('common.needs' | transloco) : ('common.wants' | transloco)
                }}</span>
              }
            </li>
          } @empty {
            <li class="meta">{{ 'savings.noCategories' | transloco: { more: '' } }}</li>
          }
        </ul>
      } @else {
        <ui-skeleton [lines]="5" />
      }
    </ui-card>
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
      min-height: 56px;
      padding: 6px 0;
      border-top: 1px solid var(--line);
    }
    li:first-child {
      border-top: 0;
    }
    .n {
      flex: 1 1 140px;
      min-width: 0;
      font-weight: 500;
      overflow-wrap: anywhere;
    }
  `,
})
export class CategoryKinds {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  private readonly day = today();
  protected readonly view = get<SplitMonth>(() => ({
    url: 'savings/split',
    query: { month: this.day.slice(0, 7), day: this.day },
  }));
  protected readonly data = latest(this.view);
  /** Spending without a category has no choice to make. */
  protected readonly categories = computed(() =>
    (this.data()?.categories ?? [])
      .filter((c) => c.id !== null)
      .sort((a, b) => a.name.localeCompare(b.name, 'pl')),
  );
  protected readonly kinds: Option<Kind>[] = [
    { value: 'need', label: tr('common.needs') },
    { value: 'want', label: tr('common.wants') },
  ];
  protected readonly note = signal<Note | null>(null);

  protected async setKind(c: CategoryKind, kind: Kind) {
    if (c.id === null || c.kind === kind) return;
    const done = tr(kind === 'need' ? 'savings.markedNeed' : 'savings.markedWant', { name: c.name });
    if (await attempt(this.note, () => this.api.put(`savings/categories/${c.id}`, { kind }), done))
      this.view.reload();
  }
}
