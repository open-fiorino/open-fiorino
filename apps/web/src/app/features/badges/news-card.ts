import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Button, Card, Icon, Picture, type PictureOf } from '../../ui';
import { type MomentId, type RuleId, RULES } from './model';
import { momentName } from './texts';

type Item = ({ kind: 'rule'; id: RuleId } | { kind: 'moment'; id: MomentId }) & {
  level: number;
  home: boolean;
};
interface News {
  /** The person never heard of any: everything from the past in one quiet message. */
  first: boolean;
  /** The level of the crest; null without one. */
  level: number | null;
  items: Item[];
}
/** What is new in the crest and among the moments, on the dashboard in one row, until closed or the screen is seen. */
@Component({
  selector: 'app-badge-news',
  imports: [Button, Card, Icon, Picture, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (newest(); as b) {
      <ui-card data-testid="badge-news">
        <div class="news">
          <ui-picture [of]="picture(b)" drawn />
          <strong>{{ text() }}</strong>
          <a uiButton="link" [small]="true" routerLink="/crest">{{ 'badges.see' | transloco }}</a>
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
  /** Of several levels of one moment at once only the highest counts, the newest first. */
  private readonly highest = computed(() => {
    const all = new Map(this.items().map((b) => [b.id, b]));
    return [...all.values()].reverse();
  });
  protected readonly newest = computed(() => this.highest()[0]);
  protected readonly picture = (b: Item): PictureOf =>
    b.kind === 'rule'
      ? { kind: 'crest', level: this.news.value()?.level ?? 1 }
      : { kind: 'badge', name: b.id, level: b.level };
  protected readonly text = computed(() => {
    const count = this.highest().length;
    const b = this.newest()!;
    if (this.news.value()?.first) return tr('badges.firstTime');
    if (count > 1) return tr('badges.newMany', { count });
    return b.kind === 'rule'
      ? tr('badges.newRule', { name: RULES[b.id].name })
      : tr('badges.newMoment', { name: momentName(b) });
  });

  protected close() {
    this.closed.set(true);
    void this.api.post('badges/seen').catch(() => undefined);
  }
}
