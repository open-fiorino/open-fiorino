import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { InvestmentsStore } from './store';

export interface AssetLine {
  id: number;
  name: string;
  note: string;
  value: string;
  /** Under the value, coloured by `tone`. */
  change: string;
  tone: number;
}

/** A short list of shares, each leading to its own screen. */
@Component({
  selector: 'app-asset-list',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (l of lines(); track l.id) {
        <li>
          <a [routerLink]="['/investments/assets', l.id]" [queryParams]="store.scope()">
            <span class="who"
              ><span class="name">{{ l.name }}</span
              ><span class="meta">{{ l.note }}</span></span
            >
            <span class="amounts"
              ><span>{{ l.value }}</span
              ><span class="small" [class.up]="l.tone > 0" [class.down]="l.tone < 0">{{
                l.change
              }}</span></span
            >
          </a>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      /* The links have space of their own above and below. */
      margin: -8px 0;
      padding: 0;
      list-style: none;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    a {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-height: 56px;
      padding: 8px 0;
      font-size: var(--type-m);
      text-decoration: none;
    }
    a:hover .name {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    span span {
      display: block;
    }
    .who {
      min-width: 0;
    }
    .name {
      overflow: hidden;
      font-weight: 500;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .meta,
    .small {
      font-size: var(--type-s);
    }
    .amounts {
      flex: none;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
  `,
})
export class AssetList {
  protected readonly store = inject(InvestmentsStore);
  readonly lines = input.required<AssetLine[]>();
}
