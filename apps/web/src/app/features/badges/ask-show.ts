import { ChangeDetectionStrategy, Component, inject, input, model } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { Choices } from '../../ui';
import type { ProfileSettings } from './public-model';

/** Asked once, with the first invitation of a person: whether it shows their crest and badges or only the name. */
@Component({
  selector: 'app-ask-show',
  imports: [Choices, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': '!asking()' },
  template: `
    @if (asking()) {
      <p>{{ 'badges.askShow' | transloco }}</p>
      <ui-choices [label]="'badges.askShow' | transloco" [options]="options" [(value)]="show" />
    }
  `,
  styles: `
    :host:not([hidden]) {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
  `,
})
export class AskShow {
  private readonly api = inject(Api);
  readonly settings = input<ProfileSettings>();
  protected readonly show = model<'name' | 'badges'>('name');
  protected readonly options = [
    { value: 'name' as const, label: tr('badges.showName'), note: tr('badges.showNameNote') },
    { value: 'badges' as const, label: tr('badges.showBadges'), note: tr('badges.showBadgesNote') },
  ];
  protected readonly asking = () => {
    const s = this.settings();
    return !!s && !s.asked && !s.off;
  };

  /** Keeps the answer; to be called before the invitation is made. */
  async save(): Promise<void> {
    if (!this.asking()) return;
    const on = this.show() === 'badges' ? { crest: true, badges: true } : {};
    await this.api.patch('profile', { ...on, asked: true });
  }
}
