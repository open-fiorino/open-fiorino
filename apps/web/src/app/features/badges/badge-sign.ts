import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, Picture, type PictureOf } from '../../ui';
import { type Badge, drawnLevel, levelOf } from './model';

/** A badge with its signs: a little house on the left when it is of the home, a lock on the right when private. The words beside
 * say the same: `signs` in the model. */
@Component({
  selector: 'app-badge-sign',
  imports: [Icon, Picture],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.waiting]': '!earned()' },
  template: `
    <ui-picture [of]="of()" [drawn]="drawn()" [again]="again()" />
    @if (badge().home) {
      <span class="sign house" aria-hidden="true"><ui-icon name="loans" [size]="14" /></span>
    }
    @if (badge().private) {
      <span class="sign lock" aria-hidden="true"><ui-icon name="lock" [size]="14" /></span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
    }
    /* Still to earn: a pencil sketch of the badge. */
    :host(.waiting) ui-picture {
      filter: grayscale(1);
      opacity: 0.38;
    }
    .sign {
      position: absolute;
      bottom: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      border: 1px solid var(--line);
      border-radius: var(--round);
      background: var(--card);
      color: var(--context);
    }
    .house {
      left: 0;
    }
    .lock {
      right: 0;
    }
  `,
})
export class BadgeSign {
  readonly badge = input.required<Pick<Badge, 'id' | 'home' | 'private' | 'levels'>>();
  readonly drawn = input(false, { transform: booleanAttribute });
  readonly again = input(0);
  protected readonly earned = computed(() => levelOf(this.badge()) > 0);
  protected readonly of = computed<PictureOf>(() => ({
    kind: 'badge',
    name: this.badge().id,
    level: drawnLevel(this.badge()),
  }));
}
