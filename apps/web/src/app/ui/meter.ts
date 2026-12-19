import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export interface MeterPart {
  /** Share of the whole bar, 0 to 1. */
  share: number;
  tone?: 'dark' | 'light' | 'money' | 'warn' | 'err';
}

/** A bar split into parts, with an optional mark (e.g. "today"). Decorative: say the numbers in text too. */
@Component({
  selector: 'ui-meter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="track">
      @for (p of parts(); track $index) {
        <span class="part" [class]="p.tone ?? 'dark'" [style.width.%]="clamp(p.share) * 100"></span>
      }
    </span>
    @if (markAt() !== null) {
      <span
        class="mark"
        [class.start]="markAt()! < 0.15"
        [class.end]="markAt()! > 0.85"
        [style.left.%]="markAt()! * 100"
        ><span class="label">{{ markLabel() }}</span></span
      >
    }
  `,
  host: { 'aria-hidden': 'true', '[class.labelled]': '!!markLabel()' },
  styles: `
    :host {
      position: relative;
      display: block;
    }
    :host(.labelled) {
      padding-top: 20px;
    }
    .track {
      display: flex;
      gap: 2px;
      height: 8px;
      overflow: hidden;
      border-radius: var(--round);
      background: var(--sunk);
    }
    .part {
      height: 100%;
    }
    .dark {
      background: var(--accent);
    }
    .light {
      background: color-mix(in srgb, var(--accent-2) 38%, #fff);
    }
    .money {
      background: var(--money);
    }
    .warn {
      background: var(--caution);
    }
    .err {
      background: var(--err);
    }
    .mark {
      position: absolute;
      bottom: -3px;
      width: 2px;
      height: 14px;
      margin-left: -1px;
      background: var(--text);
    }
    .label {
      position: absolute;
      bottom: 18px;
      left: 50%;
      transform: translateX(-50%);
      font-size: var(--type-xs);
      font-weight: 500;
      white-space: nowrap;
    }
    .start .label {
      left: 0;
      transform: none;
    }
    .end .label {
      right: 0;
      left: auto;
      transform: none;
    }
  `,
})
export class Meter {
  readonly parts = input.required<MeterPart[]>();
  readonly mark = input<number | null>(null);
  readonly markLabel = input('');
  protected readonly clamp = (x: number) => Math.min(Math.max(x, 0), 1);
  protected readonly markAt = computed(() => {
    const m = this.mark();
    return m === null ? null : this.clamp(m);
  });
}
