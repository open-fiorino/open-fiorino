import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { qrMatrix } from './qr-code';

/** A QR code drawn in the browser as SVG, with its quiet zone; `label` says what it holds. */
@Component({
  selector: 'ui-qr',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.viewBox]="'0 0 ' + side() + ' ' + side()"
      role="img"
      [attr.aria-label]="label()"
      shape-rendering="crispEdges"
    >
      <rect [attr.width]="side()" [attr.height]="side()" fill="#fff" />
      <path [attr.d]="path()" fill="#000" />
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
      border-radius: var(--radius-s);
    }
  `,
})
export class Qr {
  readonly text = input.required<string>();
  readonly label = input.required<string>();
  private readonly matrix = computed(() => qrMatrix(this.text()));
  protected readonly side = computed(() => this.matrix().length + 8);
  protected readonly path = computed(() =>
    this.matrix()
      .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')))
      .join(''),
  );
}
