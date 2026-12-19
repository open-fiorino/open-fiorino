import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type ArtName = 'saving' | 'investing' | 'debts' | 'import' | 'home';

/**
 * Pictures of the pillars and of empty screens, drawn in the accent of the place they stand in
 * (`data-pillar`). Decorative: the text beside says the same.
 */
@Component({
  selector: 'ui-art',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 240 180" fill="none">
      <circle class="tint" cx="120" cy="90" r="82" />
      @switch (name()) {
        @case ('saving') {
          <g class="b">
            <rect class="soft" x="62" y="46" width="116" height="78" rx="14" transform="rotate(-9 120 85)" />
          </g>
          <circle class="light" cx="148" cy="52" r="19" />
          <path class="on-light" d="M148 43v18M141 48h11M141 56h14" />
          <rect class="card" x="52" y="66" width="136" height="86" rx="16" />
          <path class="deep" d="M52 82a16 16 0 0 1 16-16h104a16 16 0 0 1 16 16l-59 37a17 17 0 0 1-18 0z" />
          <rect class="soft" x="70" y="130" width="54" height="8" rx="4" />
          <circle class="light" cx="166" cy="134" r="8" />
        }
        @case ('investing') {
          <rect class="card" x="44" y="40" width="152" height="108" rx="16" />
          <rect class="soft" x="64" y="104" width="18" height="28" rx="6" />
          <rect class="soft" x="92" y="90" width="18" height="42" rx="6" />
          <rect class="light" x="120" y="98" width="18" height="34" rx="6" />
          <rect class="deep" x="148" y="70" width="18" height="62" rx="6" />
          <path class="line" d="M62 86c16-4 22-20 38-18s20 14 36 4 18-28 38-32" />
          <circle class="card" cx="174" cy="40" r="11" />
          <circle class="deep" cx="174" cy="40" r="7" />
        }
        @case ('debts') {
          <circle class="ring" cx="120" cy="90" r="64" />
          <circle class="ring-on" cx="120" cy="90" r="64" pathLength="100" />
          <path
            class="card"
            d="M84 88l31-26a8 8 0 0 1 10 0l31 26v32a10 10 0 0 1-10 10H94a10 10 0 0 1-10-10z"
          />
          <path class="deep" d="M76 92l39-33a8 8 0 0 1 10 0l39 33-7 8-32-27a8 8 0 0 0-10 0L83 100z" />
          <path class="light" d="M110 130v-18a10 10 0 0 1 20 0v18z" />
        }
        @case ('import') {
          <rect class="soft" x="58" y="38" width="84" height="108" rx="14" transform="rotate(-10 100 92)" />
          <rect class="card" x="78" y="32" width="92" height="116" rx="14" />
          <rect class="soft" x="94" y="52" width="60" height="8" rx="4" />
          <rect class="soft" x="94" y="70" width="42" height="8" rx="4" />
          <rect class="soft" x="94" y="88" width="52" height="8" rx="4" />
          <circle class="deep" cx="164" cy="128" r="25" />
          <path class="on-deep" d="M164 116v22M154 129l10 10 10-10" />
        }
        @case ('home') {
          <rect class="soft" x="40" y="52" width="70" height="54" rx="12" transform="rotate(-6 75 79)" />
          <rect class="card" x="104" y="36" width="92" height="60" rx="14" />
          <path class="line" d="M116 78c12-2 14-16 26-14s14 8 24 2 12-12 18-14" />
          <rect class="card" x="56" y="88" width="104" height="58" rx="14" />
          <rect class="deep" x="70" y="104" width="46" height="9" rx="4.5" />
          <rect class="soft" x="70" y="122" width="76" height="9" rx="4.5" />
          <circle class="light" cx="172" cy="122" r="20" />
          <path class="on-light" d="M163 122l6 6 12-12" />
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      width: 200px;
      max-width: 100%;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .tint {
      fill: none;
    }
    .card {
      fill: var(--card);
      stroke: color-mix(in srgb, var(--accent) 30%, var(--card));
      stroke-width: 1.5;
    }
    .soft {
      fill: color-mix(in srgb, var(--accent-2) 38%, var(--card));
    }
    .light {
      fill: var(--accent-2);
    }
    .deep {
      fill: var(--accent);
    }
    .line,
    .on-light,
    .on-deep {
      stroke: var(--accent);
      stroke-width: 5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .on-light {
      stroke: var(--card);
      stroke-width: 3.5;
    }
    .on-deep {
      stroke: var(--card);
      stroke-width: 4.5;
    }
    .ring,
    .ring-on {
      stroke: color-mix(in srgb, var(--accent-2) 30%, var(--card));
      stroke-width: 11;
    }
    .ring-on {
      stroke: var(--accent-2);
      stroke-linecap: round;
      stroke-dasharray: 62 100;
      transform: rotate(-90deg);
      transform-origin: 120px 90px;
    }
  `,
})
export class Art {
  readonly name = input.required<ArtName>();
}
