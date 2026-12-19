import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * A person's initial in their colour. `tone` is the person's place in the household (0, 1, …); `household`
 * stands for everyone and `shared` for the shared accounts, drawn as a square. The name is for screen
 * readers only when `label` is on; next to a written name leave it off.
 */
@Component({
  selector: 'ui-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ initial() }}',
  host: {
    '[class]': 'kind()',
    '[style.--size.px]': 'size()',
    '[style.--tone]': 'color()',
    '[attr.aria-hidden]': 'label() ? null : "true"',
    '[attr.role]': 'label() ? "img" : null',
    '[attr.aria-label]': 'label() ? name() : null',
  },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: var(--size);
      height: var(--size);
      border-radius: var(--round);
      /* The person's colour, warmed by light from the upper left corner. */
      background: linear-gradient(140deg, color-mix(in oklab, var(--tone) 62%, #f0a066), var(--tone) 58%);
      color: #fff;
      font-size: max(12px, calc(var(--size) * 0.42));
      font-weight: 500;
      line-height: 1;
    }
    :host(.shared) {
      border-radius: calc(var(--size) * 0.25);
    }
  `,
})
export class Avatar {
  readonly name = input.required<string>();
  readonly tone = input<number | 'household' | 'shared'>(0);
  readonly size = input(30);
  readonly label = input(false);
  protected readonly initial = computed(() => (this.name().trim()[0] ?? '?').toLocaleUpperCase('pl'));
  protected readonly kind = computed(() => (typeof this.tone() === 'number' ? 'person' : this.tone()));
  protected readonly color = computed(() => {
    const t = this.tone();
    return typeof t === 'number' ? `var(--person-${t % 5})` : `var(--${t})`;
  });
}
