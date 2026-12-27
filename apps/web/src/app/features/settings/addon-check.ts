import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { feature, type FeatureId, Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { Check, Notice } from '../../ui';

/** Switches an add-on of one pillar on its settings; each person has their own, as on the settings of the app. */
@Component({
  selector: 'app-addon-check',
  imports: [Check, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (round of [epoch()]; track round) {
      <ui-check
        [label]="label() || f().label"
        [hint]="f().text"
        [checked]="features.on(of())"
        (checkedChange)="turn($event)"
      />
    }
    @if (message(); as m) {
      <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
    }
  `,
})
export class AddonCheck {
  protected readonly features = inject(Features);
  readonly of = input.required<FeatureId>();
  /** Its own words here, when the name alone says too little. */
  readonly label = input('');
  protected readonly f = computed(() => feature(this.of()));
  protected readonly message = signal<Note | null>(null);
  /** Bumped after a failed switch, so the box shows the stored state again. */
  protected readonly epoch = signal(0);

  protected async turn(on: boolean) {
    const label = this.f().label;
    const text = on ? tr('settings.featureOn', { label }) : tr('settings.featureOff', { label });
    if (!(await attempt(this.message, () => this.features.set({ [this.of()]: on }), text)))
      this.epoch.update((n) => n + 1);
  }
}
