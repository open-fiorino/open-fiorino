import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Button, Card, Icon, Picture, plural } from '../../ui';
import type { BadgeId } from './model';
import { BADGE_TEXTS } from './texts';

interface News {
  /** The person never heard of any: everything from the past in one message. */
  first: boolean;
  items: { id: BadgeId; level: number; home: boolean }[];
}
/** New badges on the dashboard, all in one row, until the person closes it or opens their screen. */
@Component({
  selector: 'app-badge-news',
  imports: [Button, Card, Icon, Picture, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (newest(); as b) {
      <ui-card data-testid="badge-news">
        <div class="news">
          <ui-picture [of]="{ kind: 'badge', name: b.id, level: b.level }" drawn />
          <strong>{{ text() }}</strong>
          <a uiButton="link" [small]="true" routerLink="/badges">{{ 'badges.see' | transloco }}</a>
          <button
            uiButton="icon"
            type="button"
            [attr.aria-label]="'common.close' | transloco"
            (click)="close()"
          >
            <ui-icon name="close" />
          </button>
        </div>
      </ui-card>
    }
  `,
  styles: `
    ui-card {
      padding-block: 10px;
    }
    .news {
      display: flex;
      align-items: center;
      gap: 4px 12px;
    }
    ui-picture {
      flex: none;
      width: 46px;
    }
    strong {
      flex: 1;
      min-width: 0;
      font-weight: 500;
    }
  `,
})
export class BadgeNews {
  private readonly api = inject(Api);
  private readonly news = get<News>(() => ({ url: 'badges/news' }));
  private readonly closed = signal(false);
  protected readonly items = computed(() =>
    this.closed() || !this.news.hasValue() ? [] : (this.news.value()?.items ?? []),
  );
  /** Of several levels of one badge at once only the highest counts, the newest first. */
  private readonly highest = computed(() => {
    const all = new Map(this.items().map((b) => [b.id, b]));
    return [...all.values()].reverse();
  });
  protected readonly newest = computed(() => this.highest()[0]);
  protected readonly text = computed(() => {
    const count = this.highest().length;
    if (this.news.value()?.first)
      return tr('badges.firstTime', { count: plural(count, 'badges.badgeCount') });
    return count === 1
      ? tr('badges.newOne', { name: BADGE_TEXTS[this.newest()!.id].name })
      : tr('badges.newMany', { count });
  });

  protected close() {
    this.closed.set(true);
    void this.api.post('badges/seen').catch(() => undefined);
  }
}
