import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Picture, type PictureOf, Sign } from '../../ui';
import type { Moment } from './model';

/** A moment with its signs: a little house on the left when it is of the home, a lock on the right when private. The words beside
 * say the same: `signs` in the model. */
@Component({
  selector: 'app-badge-sign',
  imports: [Picture, Sign],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-picture [of]="of()" [drawn]="drawn()" [again]="again()" />
    @if (badge().home) {
      <ui-sign class="house" name="house" circled [size]="28" />
    }
    @if (badge().private) {
      <ui-sign class="lock" name="lock" circled [size]="28" />
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
    }
    ui-sign {
      position: absolute;
      bottom: -2px;
    }
    .house {
      left: -2px;
    }
    .lock {
      right: -2px;
    }
  `,
})
export class BadgeSign {
  readonly badge = input.required<Pick<Moment, 'id' | 'home' | 'private' | 'level'>>();
  readonly drawn = input(false, { transform: booleanAttribute });
  readonly again = input(0);
  protected readonly of = computed<PictureOf>(() => ({
    kind: 'badge',
    name: this.badge().id,
    level: this.badge().level,
  }));
}
