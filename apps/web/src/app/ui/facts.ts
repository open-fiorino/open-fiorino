import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/** `<dl uiFacts>`: named values one under another, the name on the left and the value on the right. */
@Component({
  selector: 'dl[uiFacts]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: '<ng-content />',
  styles: `
    dl[uiFacts] {
      display: grid;
      grid-template-columns: minmax(0, 1fr) fit-content(64%);
      margin: 0;
      font-size: var(--type-m);
    }
    dl[uiFacts] > dt,
    dl[uiFacts] > dd {
      margin: 0;
      padding: 10px 0;
      border-bottom: 1px solid var(--line);
    }
    dl[uiFacts] > dt {
      padding-right: 16px;
      color: var(--text-2);
    }
    dl[uiFacts] > dd {
      min-width: 0;
      overflow-wrap: anywhere;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    dl[uiFacts] > dd .meta {
      display: block;
      font-size: var(--type-s);
    }
    dl[uiFacts] > dt:last-of-type,
    dl[uiFacts] > dd:last-of-type {
      border-bottom: 0;
    }
    dl[uiFacts] > .total {
      color: var(--text);
      font-weight: 500;
    }
  `,
})
export class Facts {}
