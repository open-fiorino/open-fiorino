import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Button, Card, Picture, plural } from '../../ui';
import type { BadgeId } from './model';
import { BADGE_TEXTS } from './texts';

interface News {
  /** The person never heard of any: everything from the past in one message. */
  first: boolean;
  items: { id: BadgeId; level: number; home: boolean }[];
}
/** As many are drawn; the rest are only counted. */
const DRAWN = 3;

/** New badges on the dashboard, all in one card, until the person closes it or opens their screen. */
@Component({
  selector: 'app-badge-news',
  imports: [Button, Card, Picture, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length) {
      <ui-card [heading]="heading()" [lead]="lead()" data-testid="badge-news">
        <ul>
          @for (b of drawn(); track b.id + b.level) {
            <li>
              <ui-picture [of]="{ kind: 'badge', name: b.id, level: b.level }" drawn />
              <span>{{ texts[b.id].name }}</span>
            </li>
          }
        </ul>
        @if (more() > 0) {
          <p class="meta">{{ 'badges.andMore' | transloco: { count: more() } }}</p>
        }
        <div class="row">
          <a uiButton="secondary" [small]="true" routerLink="/badges">{{ 'badges.see' | transloco }}</a>
          <button uiButton="link" [small]="true" type="button" (click)="close()">
            {{ 'dashboard.close' | transloco }}
          </button>
        </div>
      </ui-card>
    }
  `,
  styles: `
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 24px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      width: 88px;
      font-size: var(--type-m);
      font-weight: 500;
      text-align: center;
    }
  `,
})
export class BadgeNews {
  private readonly api = inject(Api);
  private readonly news = get<News>(() => ({ url: 'badges/news' }));
  private readonly closed = signal(false);
  protected readonly texts = BADGE_TEXTS;
  protected readonly items = computed(() =>
    this.closed() || !this.news.hasValue() ? [] : (this.news.value()?.items ?? []),
  );
  /** Of several levels of one badge at once only the highest is drawn, the newest first. */
  private readonly highest = computed(() => {
    const all = new Map(this.items().map((b) => [b.id, b]));
    return [...all.values()].reverse();
  });
  protected readonly drawn = computed(() => this.highest().slice(0, DRAWN));
  protected readonly more = computed(() => this.highest().length - this.drawn().length);
  protected readonly heading = computed(() => {
    const count = this.highest().length;
    if (this.news.value()?.first)
      return tr('badges.firstTime', { count: plural(count, 'badges.badgeCount') });
    return count === 1 ? tr('badges.newOne') : tr('badges.newMany', { count });
  });
  protected readonly lead = computed(() => (this.news.value()?.first ? tr('badges.firstTimeText') : ''));

  protected close() {
    this.closed.set(true);
    void this.api.post('badges/seen').catch(() => undefined);
  }
}
