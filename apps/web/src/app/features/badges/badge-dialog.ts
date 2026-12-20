import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Button, DayPipe, Dialog, Facts, plural } from '../../ui';
import { BadgeSign } from './badge-sign';
import { type Badge, levelOf } from './model';
import { BADGE_TEXTS } from './texts';

/** One badge up close: what it is for, its days, points and who sees it. A tap draws it again. */
@Component({
  selector: 'app-badge-dialog',
  imports: [BadgeSign, Button, DayPipe, Dialog, Facts, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="text()?.name ?? ''" [(open)]="open">
      @if (badge(); as b) {
        <div class="top">
          <app-badge-sign [badge]="b" [drawn]="earned()" [again]="again()" />
        </div>
        <p>{{ text()!.how }}</p>
        @if (text()!.levels; as names) {
          <dl uiFacts>
            @for (name of names; track name; let i = $index) {
              <dt>{{ name }}</dt>
              <dd>{{ b.levels[i] ? (b.levels[i] | day) : ('badges.notYet' | transloco) }}</dd>
            }
          </dl>
        } @else if (earned()) {
          <p>
            <strong>{{ 'badges.earnedOn' | transloco: { day: (b.levels[0] | day) } }}</strong>
          </p>
        }
        <p class="meta">{{ about() }}</p>
        @if (earned()) {
          <button uiButton="secondary" type="button" (click)="again.set(again() + 1)">
            {{ 'badges.drawAgain' | transloco }}
          </button>
        }
      }
    </ui-dialog>
  `,
  styles: `
    .top {
      width: 168px;
      margin: 0 auto;
    }
  `,
})
export class BadgeDialog {
  readonly badge = input<Badge | null>(null);
  readonly open = model(false);
  protected readonly again = signal(0);
  protected readonly text = computed(() => {
    const b = this.badge();
    return b && BADGE_TEXTS[b.id];
  });
  protected readonly earned = computed(() => !!this.badge() && levelOf(this.badge()!) > 0);
  protected readonly about = computed(() => {
    const b = this.badge();
    if (!b) return '';
    const points = Math.max(...b.points);
    const all = b.points.map(String).join(', ');
    return [
      b.before
        ? tr('badges.beforeText')
        : points
          ? tr('badges.givesPoints', {
              points:
                b.points.length > 1
                  ? tr('badges.pointsByLevel', { all })
                  : plural(points, 'badges.pointCount'),
            })
          : tr('badges.noPoints'),
      b.private ? (b.home ? tr('badges.privateHomeText') : tr('badges.privateText')) : tr('badges.openText'),
    ].join(' ');
  });
}
